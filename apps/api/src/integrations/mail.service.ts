import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type {
  Action,
  Approval,
  Draft,
  ImportMailInput,
  MailConnection,
  MailConnectionStatusView,
  MailDispatch,
  MailImport,
  MailImportSource,
} from '@alter-ego/shared';
import { GMAIL_REQUIRED_SCOPES } from '@alter-ego/shared';
import {
  ActionRepository,
  AppMetaRepository,
  ApprovalRepository,
  AuditRepository,
  DraftRepository,
  MailConnectionRepository,
  MailDispatchRepository,
  MailImportRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { approvalMismatch, notFound, permissionDenied, staleGrant, validation } from '../errors';
import { AuthorityService } from '../authority/authority.service';
import { canonicalDraftPayload, DomainsService } from '../domains/domains.service';
import type { GmailApiClient } from './gmail-api';
import { HttpGmailApiClient, MailSendUnknownError } from './gmail-api';
import {
  buildAuthorizationUrl,
  HttpTokenClient,
  OAUTH_REDIRECT_URI,
  type TokenClient,
} from './gmail-oauth';
import type { HttpTransport } from './transport';
import { Redactor } from './redact';
import { sanitizeHtmlBody } from './sanitize';
import { buildTextMime, makeMessageId } from './message-id';
import { SecretStore } from './secret-store';

export const MAIL_TRANSPORT = 'MAIL_TRANSPORT';
export const MAIL_TOKEN_CLIENT = 'MAIL_TOKEN_CLIENT';
export const MAIL_API_CLIENT = 'MAIL_API_CLIENT';

export interface MailSendResult {
  outcome: 'confirmed_success' | 'confirmed_failure' | 'outcome_unknown';
  dispatch: MailDispatch | null;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

interface ActionContext {
  action: Action;
  connection: MailConnection;
  draft: Draft;
  approval: Approval;
}

/**
 * Gmail connector: a real but configuration-gated local OAuth desktop flow
 * using a user-provided client id, minimal separate read/send scopes, owner-only
 * encrypted token storage, owner-selected imports with provenance and grants,
 * exact-payload dispatch through the action/approval state machine, and
 * unknown-outcome reconciliation by searching Sent via `rfc822msgid`.
 *
 * No token is ever logged or persisted in the clear; the refresh token lives
 * only in the encrypted secret store behind a `refresh_token_ref`.
 */
@Injectable()
export class MailService {
  private accessToken: string | null = null;
  private accessTokenExpiresAt = 0;
  private readonly redactor = new Redactor();

  constructor(
    @Inject(MailConnectionRepository)
    private readonly connections: MailConnectionRepository,
    @Inject(MailImportRepository) private readonly imports: MailImportRepository,
    @Inject(MailDispatchRepository) private readonly dispatches: MailDispatchRepository,
    @Inject(AppMetaRepository) private readonly appMeta: AppMetaRepository,
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(ActionRepository) private readonly actions: ActionRepository,
    @Inject(ApprovalRepository) private readonly approvals: ApprovalRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    private readonly authority: AuthorityService,
    private readonly domains: DomainsService,
    @Inject(SecretStore) private readonly secretStore: SecretStore,
    @Inject(MAIL_TRANSPORT) private readonly transport: HttpTransport,
    @Optional() @Inject(MAIL_TOKEN_CLIENT) private readonly tokenClientOverride: TokenClient | null,
    @Optional() @Inject(MAIL_API_CLIENT) private readonly apiClientOverride: GmailApiClient | null,
  ) {}

  /* ------------------------------- Status -------------------------------- */

  status(ctx: AuthorizationContext): MailConnectionStatusView {
    requireOwner(ctx);
    const connection = this.current();
    if (!connection) {
      return {
        configured: false,
        connected: false,
        status: 'not_configured',
        scopes: [],
        email: null,
        authorizationUrl: null,
        blockedReason: 'no Gmail client id configured',
      };
    }
    const authorizing = connection.status === 'authorizing';
    const authorizationUrl = authorizing
      ? buildAuthorizationUrl({
          clientId: connection.clientId,
          redirectUri: OAUTH_REDIRECT_URI,
          scopes: GMAIL_REQUIRED_SCOPES,
          state: this.appMeta.get(`gmail_oauth_state:${connection.id}`) ?? '',
        })
      : null;
    return {
      configured: true,
      connected: connection.status === 'connected',
      status: connection.status,
      scopes: connection.scopesGranted,
      email: connection.email,
      authorizationUrl,
      blockedReason: null,
    };
  }

  configure(ctx: AuthorizationContext, clientId: string): MailConnectionStatusView {
    requireOwner(ctx);
    const connection = this.connections.create({ clientId });
    const state = randomBytes(16).toString('hex');
    this.appMeta.set(`gmail_oauth_state:${connection.id}`, state);
    this.connections.setStatus(connection.id, 'authorizing');
    this.audit.record({
      actor: 'owner',
      action: 'gmail.configured',
      decision: 'allow',
      targetType: 'mail_connection',
      targetId: connection.id,
      reason: 'client id configured; authorization required',
    });
    return this.status(ctx);
  }

  async complete(ctx: AuthorizationContext, code: string, state: string): Promise<MailConnection> {
    requireOwner(ctx);
    const connection = this.current();
    if (!connection || connection.status !== 'authorizing') {
      throw validation('no Gmail authorization in progress');
    }
    const expected = this.appMeta.get(`gmail_oauth_state:${connection.id}`);
    if (!expected || expected !== state) {
      throw validation('OAuth state mismatch');
    }
    const tokens = await this.tokenClient(connection.clientId).exchangeCode({
      code,
      redirectUri: OAUTH_REDIRECT_URI,
    });
    this.redactor.register(tokens.accessToken);
    if (tokens.refreshToken) {
      this.redactor.register(tokens.refreshToken);
    }
    const granted = tokens.scope.split(/\s+/).filter((s) => s.length > 0);
    const missing = GMAIL_REQUIRED_SCOPES.filter((s) => !granted.includes(s));
    if (missing.length > 0) {
      this.connections.setStatus(connection.id, 'error');
      throw permissionDenied(`Gmail scope denied: missing ${missing.join(', ')}`);
    }
    if (!tokens.refreshToken) {
      this.connections.setStatus(connection.id, 'error');
      throw permissionDenied('Gmail authorization did not return a refresh token');
    }
    const refreshTokenRef = this.secretStore.seal(
      'gmail_refresh_token',
      `gmail:${connection.id}`,
      tokens.refreshToken,
    );
    const profile = await this.apiClient().getProfile();
    this.connections.setConnected(connection.id, {
      email: profile.email,
      scopesGranted: granted,
      refreshTokenRef,
    });
    this.accessToken = tokens.accessToken;
    this.accessTokenExpiresAt = tokens.expiresInSeconds
      ? Date.now() + tokens.expiresInSeconds * 1000
      : Date.now() + 3600_000;
    this.audit.record({
      actor: 'owner',
      action: 'gmail.connected',
      decision: 'allow',
      targetType: 'mail_connection',
      targetId: connection.id,
      reason: `connected as ${profile.email} with scopes ${granted.join(', ')}`,
    });
    return this.connections.getById(connection.id) as MailConnection;
  }

  revoke(ctx: AuthorizationContext): MailConnection {
    requireOwner(ctx);
    const connection = this.current();
    if (!connection) {
      throw notFound('mail connection', '(none)');
    }
    if (connection.refreshTokenRef) {
      this.secretStore.delete(connection.refreshTokenRef);
    }
    this.connections.clearRefreshTokenRef(connection.id);
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    const revoked = this.connections.revoke(connection.id, 'owner revoked');
    if (!revoked) {
      throw notFound('mail connection', connection.id);
    }
    this.audit.record({
      actor: 'owner',
      action: 'gmail.revoked',
      decision: 'deny',
      targetType: 'mail_connection',
      targetId: connection.id,
      reason: 'owner revoked',
    });
    return revoked;
  }

  /* ------------------------------- Import -------------------------------- */

  listImports(ctx: AuthorizationContext): MailImport[] {
    requireOwner(ctx);
    return this.imports.list();
  }

  /** Lists candidate message ids (owner selects what to import). */
  async searchMessages(
    ctx: AuthorizationContext,
    query: string,
  ): Promise<Array<{ id: string; threadId: string }>> {
    requireOwner(ctx);
    this.requireConnected();
    return this.apiClient().listMessages(query);
  }

  /** Imports a single owner-selected message with provenance and a read grant. */
  async importMessage(ctx: AuthorizationContext, input: ImportMailInput): Promise<MailImport> {
    requireOwner(ctx);
    const connection = this.requireConnected();
    const existing = this.imports.getByGmailMessageId(connection.id, input.gmailMessageId);
    if (existing) {
      return existing;
    }
    const message = await this.apiClient().getMessage(input.gmailMessageId);
    const body = sanitizeHtmlBody(message.body);
    const grant = this.createReadGrant(connection.id, input.gmailMessageId);
    const source: MailImportSource = input.source ?? 'message';
    const imported = this.imports.create({
      connectionId: connection.id,
      gmailMessageId: input.gmailMessageId,
      gmailThreadId: input.gmailThreadId,
      rfc822MessageId: message.rfc822MessageId,
      subject: message.subject,
      fromAddress: message.from,
      toAddress: message.to,
      date: message.date,
      body,
      bodySha256: sha256(body),
      source,
      provenance: `gmail:${input.gmailMessageId}:${input.gmailThreadId}`,
      grantId: grant.id,
    });
    this.audit.record({
      actor: 'owner',
      action: 'gmail.imported',
      decision: 'allow',
      targetType: 'mail_import',
      targetId: imported.id,
      reason: `imported message ${input.gmailMessageId} (${source})`,
    });
    return imported;
  }

  /**
   * Drafts a reply to an imported message. The draft is a versioned
   * `email_reply` draft whose target is the Gmail connection id, so the later
   * action/approval/dispatch flow scopes grants to that connection.
   */
  draftReply(ctx: AuthorizationContext, importId: string, body: string): Draft {
    requireOwner(ctx);
    const imported = this.imports.getById(importId);
    if (!imported) {
      throw notFound('mail import', importId);
    }
    const connection = this.requireConnected();
    const caseRecord = this.domains.createCase(ctx, {
      goalId: null,
      domain: 'email',
      payload: { subject: imported.subject, threadRef: imported.gmailThreadId },
    });
    return this.domains.createDraft(ctx, caseRecord.id, {
      kind: 'email_reply',
      subject: imported.subject.startsWith('Re:') ? imported.subject : `Re: ${imported.subject}`,
      body,
      recipient: imported.fromAddress,
      target: connection.id,
    });
  }

  /* ------------------------------ Dispatch ------------------------------- */

  listDispatches(ctx: AuthorizationContext): MailDispatch[] {
    requireOwner(ctx);
    return this.dispatches.list();
  }

  /** Owner explicitly grants `act` + `disclose` for a prepared send. */
  authorizeSend(ctx: AuthorizationContext, actionId: string): void {
    requireOwner(ctx);
    const { action, connection } = this.loadActionContext(actionId);
    this.authority.createGrant(ctx, {
      granteeKind: 'run',
      granteeId: action.runId ?? '',
      perm: 'act',
      resourceKind: 'account',
      resourceId: connection.id,
      purpose: 'send approved Gmail reply',
    });
    this.authority.createGrant(ctx, {
      granteeKind: 'run',
      granteeId: action.runId ?? '',
      perm: 'disclose',
      resourceKind: 'account',
      resourceId: connection.id,
      purpose: 'send approved Gmail reply',
    });
  }

  /**
   * Dispatches an approved Gmail reply. Re-runs the fresh act grant + snapshot
   * checks via `verifyDispatch`, verifies recipient/thread/subject against the
   * snapshot, performs a fresh disclose grant check, records the attempt and
   * stable RFC Message-ID before the API call, and never auto-retries an
   * unknown outcome.
   */
  async dispatch(ctx: AuthorizationContext, actionId: string): Promise<MailSendResult> {
    requireOwner(ctx);
    const { action, connection, draft, approval } = this.loadActionContext(actionId);

    const payload = canonicalDraftPayload(draft);
    this.authority.verifyDispatch(actionId, payload);

    if (approval.snapshot.recipient !== draft.recipient) {
      throw approvalMismatch('recipient changed after approval');
    }
    if (approval.snapshot.target !== draft.target) {
      throw approvalMismatch('thread/target changed after approval');
    }

    const disclose = this.authority.evaluateDisclose(
      { kind: 'run', id: action.runId ?? '' },
      'account',
      connection.id,
      'send Gmail reply',
    );
    if (!disclose.allowed) {
      throw staleGrant(disclose.reason ?? 'no disclose grant');
    }

    if (connection.status !== 'connected') {
      throw validation('Gmail connection is not connected');
    }

    // Duplicate prevention: claim the action transactionally.
    const claimed = this.actions.transition(actionId, ['Approved', 'Queued'], 'Dispatching');
    if (!claimed) {
      throw validation(`action cannot be dispatched from state ${action.state}`);
    }

    let dispatchRow = this.dispatches.getByActionId(actionId);
    if (!dispatchRow) {
      dispatchRow = this.dispatches.create({
        actionId,
        connectionId: connection.id,
        rfc822MessageId: makeMessageId(actionId),
        gmailThreadId: null,
        toAddress: draft.recipient,
        subject: draft.subject,
      });
    }

    const mime = buildTextMime({
      from: connection.email ?? 'owner@example.test',
      to: draft.recipient,
      subject: draft.subject,
      body: draft.body,
      messageId: dispatchRow.rfc822MessageId,
    });

    try {
      const sent = await this.apiClient().send(mime, null);
      this.dispatches.markSent(dispatchRow.id, sent.id);
      this.actions.addAttempt({
        actionId,
        attemptNo: this.actions.nextAttemptNo(actionId),
        requestFingerprint: action.payloadHash,
        result: 'sent',
        detail: sent.id,
      });
      this.actions.transition(actionId, ['Dispatching'], 'ConfirmedSuccess');
      this.audit.record({
        actor: 'owner',
        action: 'gmail.sent',
        decision: 'allow',
        targetType: 'action',
        targetId: actionId,
        reason: `sent ${dispatchRow.rfc822MessageId} to ${draft.recipient}`,
      });
      return {
        outcome: 'confirmed_success',
        dispatch: this.dispatches.getById(dispatchRow.id),
      };
    } catch (err) {
      const message = this.redactor.redact(err instanceof Error ? err.message : String(err));
      if (err instanceof MailSendUnknownError) {
        this.dispatches.markUnknown(dispatchRow.id, message);
        this.authority.markOutcomeUnknown(actionId, message);
        return {
          outcome: 'outcome_unknown',
          dispatch: this.dispatches.getById(dispatchRow.id),
        };
      }
      this.dispatches.markFailed(dispatchRow.id, message);
      this.actions.addAttempt({
        actionId,
        attemptNo: this.actions.nextAttemptNo(actionId),
        requestFingerprint: action.payloadHash,
        result: 'failed',
        detail: message,
      });
      this.actions.transition(actionId, ['Dispatching'], 'ConfirmedFailure');
      this.audit.record({
        actor: 'owner',
        action: 'gmail.send_failed',
        decision: 'deny',
        targetType: 'action',
        targetId: actionId,
        reason: message,
      });
      return { outcome: 'confirmed_failure', dispatch: this.dispatches.getById(dispatchRow.id) };
    }
  }

  /**
   * Reconciles an unknown-outcome send by searching Sent via `rfc822msgid`.
   * A found message confirms success; absence confirms failure. Never a blind
   * retry.
   */
  async reconcile(
    ctx: AuthorizationContext,
    actionId: string,
  ): Promise<{ outcome: 'confirmed_success' | 'confirmed_failure'; evidence: string }> {
    requireOwner(ctx);
    const action = this.actions.getById(actionId);
    if (!action) {
      throw notFound('action', actionId);
    }
    if (action.state !== 'OutcomeUnknown' && action.state !== 'Reconciling') {
      throw validation(`only an unknown outcome can be reconciled (currently ${action.state})`);
    }
    const dispatchRow = this.dispatches.getByActionId(actionId);
    if (!dispatchRow) {
      throw notFound('mail dispatch', actionId);
    }
    const found = await this.apiClient().searchSent(dispatchRow.rfc822MessageId);
    if (found) {
      this.dispatches.markSent(dispatchRow.id, found.id);
      const evidence = `sent message ${found.id} found via rfc822msgid`;
      this.authority.reconcile(actionId, 'confirmed_success', evidence);
      return { outcome: 'confirmed_success', evidence };
    }
    const evidence = 'no sent message found via rfc822msgid';
    this.authority.reconcile(actionId, 'confirmed_failure', evidence);
    return { outcome: 'confirmed_failure', evidence };
  }

  /* ------------------------------ Internals ------------------------------ */

  private current(): MailConnection | null {
    const all = this.connections.list();
    return all[all.length - 1] ?? null;
  }

  private requireConnected(): MailConnection {
    const connection = this.current();
    if (!connection) {
      throw validation('no Gmail connection configured');
    }
    if (connection.status !== 'connected') {
      throw validation(`Gmail connection is ${connection.status}; connect before using`);
    }
    return connection;
  }

  private loadActionContext(actionId: string): ActionContext {
    const action = this.actions.getById(actionId);
    if (!action) {
      throw notFound('action', actionId);
    }
    const draftId = action.draftId;
    if (!draftId) {
      throw validation('mail dispatch requires a draft-backed action');
    }
    const draft = this.drafts.getById(draftId);
    if (!draft) {
      throw notFound('draft', draftId);
    }
    const connection = this.connections.getById(draft.target);
    if (!connection) {
      throw notFound('mail connection', draft.target);
    }
    const approval = action.approvalId ? this.approvals.getById(action.approvalId) : null;
    if (!approval) {
      throw approvalMismatch('action has no approval');
    }
    return { action, connection, draft, approval };
  }

  private createReadGrant(connectionId: string, messageId: string) {
    return this.authority.createGrant(
      { principal: 'owner', purpose: 'import mail', grantee: { kind: 'owner', id: 'owner' } },
      {
        granteeKind: 'owner',
        granteeId: 'owner',
        perm: 'read',
        resourceKind: 'account',
        resourceId: connectionId,
        purpose: `import Gmail message ${messageId}`,
      },
    );
  }

  private tokenClient(clientId: string): TokenClient {
    if (this.tokenClientOverride) {
      return this.tokenClientOverride;
    }
    return new HttpTokenClient(this.transport, clientId, OAUTH_REDIRECT_URI);
  }

  private apiClient(): GmailApiClient {
    if (this.apiClientOverride) {
      return this.apiClientOverride;
    }
    return new HttpGmailApiClient(this.transport, () => this.getAccessToken());
  }

  private async getAccessToken(): Promise<string> {
    const connection = this.requireConnected();
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 30_000) {
      return this.accessToken;
    }
    if (!connection.refreshTokenRef) {
      throw validation('no refresh token available');
    }
    const refreshToken = this.secretStore.open(connection.refreshTokenRef);
    this.redactor.register(refreshToken);
    try {
      const tokens = await this.tokenClient(connection.clientId).refresh({ refreshToken });
      this.redactor.register(tokens.accessToken);
      this.accessToken = tokens.accessToken;
      this.accessTokenExpiresAt = tokens.expiresInSeconds
        ? Date.now() + tokens.expiresInSeconds * 1000
        : Date.now() + 3600_000;
      return tokens.accessToken;
    } catch (err) {
      // OAuth expiry/revocation: mark the connection so the UI reports it
      // truthfully and future sends are blocked rather than retried silently.
      this.connections.setStatus(connection.id, 'expired');
      this.accessToken = null;
      this.accessTokenExpiresAt = 0;
      const message = this.redactor.redact(err instanceof Error ? err.message : String(err));
      throw new Error(`Gmail token refresh failed (re-authorize required): ${message}`, {
        cause: err,
      });
    }
  }
}
