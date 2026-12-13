import { Injectable, Inject } from '@nestjs/common';
import type { Conversation, Message } from '@alter-ego/shared';
import {
  ApprovalRepository,
  CaseRepository,
  ConversationRepository,
  DraftRepository,
  GoalRepository,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { notFound } from '../errors';

const PROVIDER_UNAVAILABLE =
  'Provider unavailable: no agent reply is produced in this stage. Use an explicitly named ' +
  'local command (try /help) or open the Cases, Drafts, and Approvals views to act directly.';

interface CommandResult {
  reply: string;
}

/**
 * Local chat routing. Owner messages are always persisted; a coordinator reply
 * is only produced by an explicitly named local command that reads real state
 * (never a fabricated agent answer). Any other message surfaces that the
 * provider is unavailable rather than inventing a response.
 */
@Injectable()
export class ConversationsService {
  constructor(
    @Inject(ConversationRepository) private readonly conversations: ConversationRepository,
    @Inject(GoalRepository) private readonly goals: GoalRepository,
    @Inject(CaseRepository) private readonly cases: CaseRepository,
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(ApprovalRepository) private readonly approvals: ApprovalRepository,
  ) {}

  listConversations(ctx: AuthorizationContext): Conversation[] {
    requireOwner(ctx);
    return this.conversations.listConversations();
  }

  createConversation(
    ctx: AuthorizationContext,
    input: { caseId: string | null; title: string | null },
  ): Conversation {
    requireOwner(ctx);
    if (input.caseId && !this.cases.getById(input.caseId)) {
      throw notFound('case', input.caseId);
    }
    return this.conversations.createConversation(input);
  }

  listMessages(ctx: AuthorizationContext, conversationId: string): Message[] {
    requireOwner(ctx);
    if (!this.conversations.getConversation(conversationId)) {
      throw notFound('conversation', conversationId);
    }
    return this.conversations.listMessages(conversationId);
  }

  /**
   * Persists an owner message and routes it. Known commands produce a truthful
   * coordinator reply from real state; everything else reports the provider
   * unavailable. No agent reply is ever fabricated.
   */
  sendMessage(ctx: AuthorizationContext, conversationId: string, body: string): Message[] {
    requireOwner(ctx);
    if (!this.conversations.getConversation(conversationId)) {
      throw notFound('conversation', conversationId);
    }
    const owner = this.conversations.addMessage({
      conversationId,
      author: 'owner',
      body,
      runId: null,
    });
    const command = this.route(body);
    const reply = this.conversations.addMessage({
      conversationId,
      author: command.reply.startsWith('Provider unavailable') ? 'system' : 'coordinator',
      body: command.reply,
      runId: null,
    });
    return [owner, reply];
  }

  /** Maps an owner message to a named local command result (or unavailable). */
  private route(body: string): CommandResult {
    const trimmed = body.trim();
    if (trimmed === '/help') {
      return {
        reply:
          'Available local commands: /help (this list), /status (state summary). ' +
          'Draft composition, approval, and workflow controls live in the Cases and Approvals views.',
      };
    }
    if (trimmed === '/status') {
      const pending = this.approvals.list().filter((a) => a.decision === 'pending').length;
      return {
        reply:
          `State: ${this.goals.list().length} goal(s), ${this.cases.list().length} case(s), ` +
          `${this.drafts.list().length} draft revision(s), ${pending} pending approval(s). ` +
          'Provider is unavailable; no model-generated reply was produced.',
      };
    }
    return { reply: PROVIDER_UNAVAILABLE };
  }
}
