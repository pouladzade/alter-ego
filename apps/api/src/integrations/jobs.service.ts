import { Inject, Injectable } from '@nestjs/common';
import type { CreateJobSourceInput, Draft, JobSource, ProviderRun } from '@alter-ego/shared';
import {
  AuditRepository,
  DraftRepository,
  JobSourceRepository,
  MailImportRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound, validation } from '../errors';
import { DomainsService } from '../domains/domains.service';
import { ProviderService } from '../provider/provider.service';

/**
 * LinkedIn-assisted job application flow. Per the LinkedIn User Agreement and
 * Apply Connect policy, this module performs NO scraping, login, or automated
 * UI submission — LinkedIn is a job *source* only.
 *
 * The owner registers a source with the actual job posting text plus
 * company/location, prepares it (opens a jobs case carrying those real
 * details), then either generates a tailored `job_application` draft through
 * the provider under the claim-granular grant gate (selected profile facts
 * only — the provider is never asked to invent applicant facts) or composes a
 * manual draft when the provider is blocked/unavailable. The owner reviews and
 * edits the draft and approves the exact payload. Handoff then gives the owner
 * the reviewed draft and the source link. Every stage is a separate, guarded
 * transition with its own timestamp: prepared → handed_off →
 * submitted_by_owner → confirmed. No generic placeholder is ever presented as
 * prepared application material, and a handoff can never jump straight to a
 * confirmed outcome.
 */
@Injectable()
export class JobSourceService {
  constructor(
    @Inject(JobSourceRepository) private readonly sources: JobSourceRepository,
    @Inject(MailImportRepository) private readonly imports: MailImportRepository,
    @Inject(AuditRepository) private readonly audit: AuditRepository,
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    private readonly domains: DomainsService,
    private readonly provider: ProviderService,
  ) {}

  list(ctx: AuthorizationContext): JobSource[] {
    requireOwner(ctx);
    return this.sources.list();
  }

  /**
   * Registers a user-pasted LinkedIn link or an imported LinkedIn job alert
   * together with the actual posting text, company, and location the owner
   * supplied. Alert sources must also carry an owner-pasted HTTPS LinkedIn job
   * URL (`jobUrl`), because their imported-message reference alone gives the
   * owner no clickable link at handoff. Preparation can only work from these
   * owner-provided details.
   */
  create(ctx: AuthorizationContext, input: CreateJobSourceInput): JobSource {
    requireOwner(ctx);
    if (input.kind === 'linkedin_link' && !isLinkedInUrl(input.ref)) {
      throw validation('a linkedin_link source must reference an https:// linkedin.com URL');
    }
    if (input.kind === 'linkedin_alert') {
      if (!this.imports.getById(input.ref)) {
        throw validation('a linkedin_alert source must reference an imported Gmail message');
      }
      if (input.jobUrl === undefined) {
        throw validation(
          'a linkedin_alert source must include the LinkedIn job URL (owner-pasted): the imported message alone gives no clickable link at handoff',
        );
      }
      if (!isLinkedInUrl(input.jobUrl)) {
        throw validation('the alert job URL must be an https:// linkedin.com URL');
      }
    }
    if (input.jobUrl !== undefined && !isLinkedInUrl(input.jobUrl)) {
      throw validation('jobUrl must be an https:// linkedin.com URL');
    }
    const source = this.sources.create({
      kind: input.kind,
      ref: input.ref,
      jobUrl: input.jobUrl ?? null,
      title: input.title ?? null,
      role: input.role,
      company: input.company,
      location: input.location,
      postingText: input.postingText,
    });
    this.audit.record({
      actor: 'owner',
      action: 'job_source.created',
      decision: 'allow',
      targetType: 'job_source',
      targetId: source.id,
      reason: `${input.kind} for role ${input.role} at ${input.company} (${input.location})`,
    });
    return source;
  }

  /**
   * Prepares real application material: opens a jobs case whose payload carries
   * the owner-provided posting text, company, location, and source link. No
   * placeholder body is composed here — a draft exists only after the owner
   * generates one (provider-assisted) or composes one (manual).
   */
  prepare(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    const source = this.requireSource(id);
    if (source.status !== 'pending_review') {
      throw validation(
        `cannot prepare a job source in status ${source.status} (only pending_review sources can be prepared)`,
      );
    }
    const caseRecord = this.domains.createCase(ctx, {
      goalId: null,
      domain: 'jobs',
      payload: {
        role: source.role,
        location: source.location,
        company: source.company,
        postingText: source.postingText,
        sourceRef: sourceLink(source),
      },
    });
    this.sources.linkCase(id, caseRecord.id);
    const updated = this.sources.markPrepared(id);
    if (!updated) {
      throw validation(`cannot prepare a job source in status ${source.status}`);
    }
    this.audit.record({
      actor: 'owner',
      action: 'job_source.prepared',
      decision: 'allow',
      targetType: 'job_source',
      targetId: id,
      reason: `jobs case ${caseRecord.id} opened with owner-provided posting details`,
    });
    return updated;
  }

  /**
   * Generates a tailored application draft from the owner-provided posting text
   * and the profile facts the owner just selected. Access is claim-granular:
   * `grantCaseAccess` grants the case (which carries the posting text) plus
   * exactly the selected claim ids to the stable case-scoped principal, and
   * the run's context is then filtered to exactly those selected claims (with
   * a fresh read + process grant check on each), so claims granted to earlier
   * runs on this case are never disclosed to a later run that did not select
   * them. The provider run is blocked with zero case data otherwise, and the
   * prompt never asks the provider to invent applicant facts. When the
   * provider is unavailable or blocked, the run reports the truthful reason
   * and no draft is produced — the owner composes a manual draft instead.
   */
  async generateDraft(
    ctx: AuthorizationContext,
    id: string,
    claimIds: string[],
  ): Promise<{ run: ProviderRun; draft: Draft | null }> {
    requireOwner(ctx);
    const source = this.requireSource(id);
    if (source.status !== 'prepared') {
      throw validation(
        `cannot generate a draft for a job source in status ${source.status} (prepare it first)`,
      );
    }
    if (!source.caseId) {
      throw validation('job source has no case; prepare it first');
    }
    this.provider.grantCaseAccess(ctx, source.caseId, { claimIds });
    return this.provider.runDraft(ctx, source.caseId, { claimIds });
  }

  /**
   * Hands LinkedIn submission off to the owner. Valid only from `prepared` and
   * only when the case's LATEST `job_application` draft revision is a reviewed
   * (approved, non-stale) draft — an older approved revision does not count
   * while a newer revision is still being edited, and the owner must review
   * and approve the exact payload before the handoff gives them a usable draft
   * and the source link.
   */
  handOff(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    const source = this.requireSource(id);
    if (source.status !== 'prepared') {
      throw validation(
        `cannot hand off a job source in status ${source.status} (only prepared sources can be handed off)`,
      );
    }
    if (!source.caseId) {
      throw validation('job source has no case; prepare it first');
    }
    const latest = this.drafts.latestByCase(source.caseId);
    const reviewed =
      latest !== null &&
      latest.kind === 'job_application' &&
      latest.status === 'approved' &&
      !latest.stale;
    if (!reviewed) {
      throw validation(
        'handoff requires the latest job_application draft revision to be a reviewed application draft (approved, non-stale): compose or generate a draft, then submit it for approval and approve the exact payload',
      );
    }
    const updated = this.sources.markHandedOff(id);
    if (!updated) {
      throw validation(`cannot hand off a job source in status ${source.status}`);
    }
    this.audit.record({
      actor: 'owner',
      action: 'job_source.handed_off',
      decision: 'allow',
      targetType: 'job_source',
      targetId: id,
      reason: 'LinkedIn submission handed to owner with a reviewed draft (not automated)',
    });
    return updated;
  }

  /** The owner reports they submitted on LinkedIn themselves (only from handed_off). */
  markSubmitted(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    const source = this.requireSource(id);
    if (source.status !== 'handed_off') {
      throw validation(
        `cannot report a submission for a job source in status ${source.status} (only handed_off sources can be reported submitted)`,
      );
    }
    const updated = this.sources.markSubmittedByOwner(id);
    if (!updated) {
      throw validation(`cannot report a submission for a job source in status ${source.status}`);
    }
    this.audit.record({
      actor: 'owner',
      action: 'job_source.submitted_by_owner',
      decision: 'allow',
      targetType: 'job_source',
      targetId: id,
      reason: 'owner reported they submitted on LinkedIn',
    });
    return updated;
  }

  /**
   * The owner confirms the submission outcome. Valid only from
   * `submitted_by_owner` — a handoff can never jump straight to confirmed.
   */
  confirm(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    const source = this.requireSource(id);
    if (source.status !== 'submitted_by_owner') {
      throw validation(
        `cannot confirm a job source in status ${source.status} (only owner-reported submissions can be confirmed)`,
      );
    }
    const updated = this.sources.markConfirmed(id);
    if (!updated) {
      throw validation(`cannot confirm a job source in status ${source.status}`);
    }
    this.audit.record({
      actor: 'owner',
      action: 'job_source.confirmed',
      decision: 'allow',
      targetType: 'job_source',
      targetId: id,
      reason: 'owner confirmed LinkedIn submission outcome',
    });
    return updated;
  }

  /** Abandons a source before the owner submitted (terminal). */
  abandon(ctx: AuthorizationContext, id: string): JobSource {
    requireOwner(ctx);
    const source = this.requireSource(id);
    if (
      source.status !== 'pending_review' &&
      source.status !== 'prepared' &&
      source.status !== 'handed_off'
    ) {
      throw validation(
        `cannot abandon a job source in status ${source.status} (only pending_review, prepared, or handed_off sources can be abandoned)`,
      );
    }
    const updated = this.sources.markAbandoned(id);
    if (!updated) {
      throw validation(`cannot abandon a job source in status ${source.status}`);
    }
    this.audit.record({
      actor: 'owner',
      action: 'job_source.abandoned',
      decision: 'allow',
      targetType: 'job_source',
      targetId: id,
      reason: 'owner abandoned this job source',
    });
    return updated;
  }

  private requireSource(id: string): JobSource {
    const source = this.sources.getById(id);
    if (!source) {
      throw notFound('job source', id);
    }
    return source;
  }
}

/**
 * The clickable LinkedIn URL for a job source: alert sources carry it in
 * `jobUrl` (their `ref` is the imported-message id), link sources in `ref`.
 */
function sourceLink(source: JobSource): string {
  return source.jobUrl ?? source.ref;
}

/**
 * Conservative check that a pasted link points at an HTTPS LinkedIn URL. HTTP
 * is rejected outright, and no scraping or automated access is performed — this
 * is only a provenance guard for the stored link.
 */
export function isLinkedInUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'linkedin.com' || parsed.hostname.endsWith('.linkedin.com'))
    );
  } catch {
    return false;
  }
}
