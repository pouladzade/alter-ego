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
import { ProviderService } from '../provider/provider.service';

interface CommandResult {
  reply: string;
}

/**
 * Local chat routing. Owner messages are always persisted; a coordinator reply
 * is produced either by an explicitly named local command that reads real
 * state, or — when the provider is available — by a bounded provider turn whose
 * run status and usage are persisted. Anything else surfaces that the provider
 * is unavailable rather than inventing a response.
 */
@Injectable()
export class ConversationsService {
  constructor(
    @Inject(ConversationRepository) private readonly conversations: ConversationRepository,
    @Inject(GoalRepository) private readonly goals: GoalRepository,
    @Inject(CaseRepository) private readonly cases: CaseRepository,
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(ApprovalRepository) private readonly approvals: ApprovalRepository,
    @Inject(ProviderService) private readonly provider: ProviderService,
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
   * coordinator reply from real state; everything else runs a bounded provider
   * turn (if available). No agent reply is ever fabricated.
   */
  async sendMessage(
    ctx: AuthorizationContext,
    conversationId: string,
    body: string,
  ): Promise<Message[]> {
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
    if (command) {
      const reply = this.conversations.addMessage({
        conversationId,
        author: 'coordinator',
        body: command.reply,
        runId: null,
      });
      return [owner, reply];
    }
    const { run, reply } = await this.provider.runChat(ctx, conversationId, body);
    const replyMessage = this.conversations.addMessage({
      conversationId,
      author: reply.startsWith('Provider') ? 'system' : 'coordinator',
      body: reply,
      runId: run.id,
    });
    return [owner, replyMessage];
  }

  /** Maps an owner message to a named local command result (or null). */
  private route(body: string): CommandResult | null {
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
          `Provider is ${this.provider.getStatus().availability}.`,
      };
    }
    return null;
  }
}
