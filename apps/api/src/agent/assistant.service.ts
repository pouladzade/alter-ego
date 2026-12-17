import { Inject, Injectable, Optional } from '@nestjs/common';
import type { AgentEvent } from '@alter-ego/shared';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { requireOwner } from '../authorization/authorization-context';
import { AgentRunner } from './agent.runner';
import { AgentService } from './agent.service';
import { DocumentsService } from '../documents/documents.service';
import { DomainsService } from '../domains/domains.service';
import { ExpertsService } from '../experts/experts.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { ProblemsService } from '../problems/problems.service';
import { SchedulesService } from '../schedules/schedules.service';
import { RetrievalService } from '../retrieval/retrieval.service';
import { buildAssistantTools } from './assistant-tools';
import { withEarlierTalk } from './earlier-talk';
import type { TurnRunner } from './assistant-turn';
import { TURN_RUNNER } from './assistant-turn';

/** Messages the clone reads again after a restart. */
const EARLIER_MESSAGES = 30;

/**
 * The owner's central chat agent. Each owner message is one turn of a resumable
 * conversation. Replies, tool calls and errors land in the same event log the
 * board shows, so the manual screens and the chat always agree.
 */
@Injectable()
export class AssistantService {
  private sessionId: string | null = null;
  /** Messages up to this one belong to an earlier conversation. */
  private startedAfter = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    @Inject(AgentService) private readonly agent: AgentService,
    @Inject(AgentRunner) private readonly runner: AgentRunner,
    @Inject(TURN_RUNNER) private readonly turn: TurnRunner,
    @Inject(KnowledgeService) private readonly knowledge: KnowledgeService,
    @Inject(RetrievalService) private readonly retrieval: RetrievalService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(DomainsService) private readonly domains: DomainsService,
    @Optional()
    @Inject(ExpertsService)
    private readonly experts: ExpertsService | null = null,
    @Optional()
    @Inject(SchedulesService)
    private readonly schedules: SchedulesService | null = null,
    @Optional()
    @Inject(ProblemsService)
    private readonly problems: ProblemsService | null = null,
  ) {}

  /** Records the owner's message and answers it in the background. */
  send(ctx: AuthorizationContext, message: string, via: 'typed' | 'voice' = 'typed'): AgentEvent {
    requireOwner(ctx);
    const event = this.agent.chat(ctx, message, via);
    this.queue = this.queue.then(() => this.answer(ctx, event, via));
    return event;
  }

  /** Begins a new conversation: nothing said until now carries over. */
  startFresh(): void {
    this.sessionId = null;
    this.startedAfter = this.agent.latestEventId();
  }

  /** Resolves when every queued turn has finished (used by tests). */
  idle(): Promise<void> {
    return this.queue;
  }

  private async answer(
    ctx: AuthorizationContext,
    { id, text: message }: AgentEvent,
    via: 'typed' | 'voice',
  ): Promise<void> {
    const source = via === 'voice' ? { source: 'assistant', via } : { source: 'assistant' };
    try {
      const tools = buildAssistantTools(ctx, {
        agent: this.agent,
        runner: this.runner,
        knowledge: this.knowledge,
        retrieval: this.retrieval,
        documents: this.documents,
        domains: this.domains,
        experts: this.experts,
        schedules: this.schedules,
        problems: this.problems,
      }).map((spec) =>
        spec.writes
          ? {
              ...spec,
              run: (args: Record<string, unknown>) => {
                this.agent.auditAssistantTool(spec.name, args);
                return spec.run(args);
              },
            }
          : spec,
      );
      const rules = this.experts?.generalRules(ctx).rules ?? [];
      // After a restart the model starts anew, but the owner still sees the same conversation.
      const text =
        this.sessionId === null
          ? withEarlierTalk(
              this.agent
                .talkBefore(ctx, id, EARLIER_MESSAGES)
                .filter((said) => said.id > this.startedAfter),
              message,
            )
          : message;
      const input = { text, sessionId: this.sessionId, tools, rules };
      for await (const event of this.turn(input)) {
        switch (event.kind) {
          case 'session':
            this.sessionId = event.id;
            break;
          case 'assistant':
            this.agent.recordEvent('assistant', event.text, { data: source });
            break;
          case 'tool':
            this.agent.recordEvent('tool', event.name.replace(/^mcp__assistant__/, ''), {
              data: { ...source, input: event.input },
            });
            break;
          case 'tool_result':
            this.agent.recordEvent(
              event.isError ? 'error' : 'tool_result',
              event.summary || '(empty)',
              {
                data: source,
              },
            );
            break;
          case 'result':
            if (!event.ok) {
              this.agent.recordEvent('error', `Assistant stopped: ${event.text}`, { data: source });
            }
            break;
          case 'error':
            this.agent.recordEvent('error', event.message, { data: source });
            break;
          case 'init':
            break;
        }
      }
    } catch (error) {
      this.agent.recordEvent(
        'error',
        `Assistant failed: ${error instanceof Error ? error.message : String(error)}`,
        { data: source },
      );
    }
  }
}
