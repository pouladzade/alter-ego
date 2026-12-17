import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ActionRepository,
  AgentEventRepository,
  AgentTaskRepository,
  AppMetaRepository,
  AuditRepository,
  CaseRepository,
  ClaimRepository,
  DraftRepository,
  EffectLedgerRepository,
  EmbeddingRepository,
  EntityRepository,
  EvidenceRepository,
  RelationshipRepository,
  SearchRepository,
  VaultRepository,
  VaultStore,
  allMigrations,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import type { DatabaseConnection } from '@alter-ego/storage';
import type { AuthorizationContext } from '../authorization/authorization-context';
import { AgentRunner } from '../agent/agent.runner';
import { AgentService } from '../agent/agent.service';
import { createExpertBriefs } from '../experts/expert-briefs';
import { createExpertLimits } from '../experts/expert-limits';
import { AssistantService } from '../agent/assistant.service';
import type { TurnRunner } from '../agent/assistant-turn';
import { DocumentsService } from '../documents/documents.service';
import type { DomainsService } from '../domains/domains.service';
import { EmbeddingService } from '../embeddings/embedding.service';
import { EmbeddingModelStore } from '../embeddings/model-store';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { RetrievalService } from '../retrieval/retrieval.service';
import type { Person, Question } from './format';

export const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'clone-test',
  grantee: { kind: 'owner', id: 'owner' },
};

/**
 * The only chat tools a clone test turn may use: reading the made-up person.
 * All questions share one database, so nothing that shows earlier questions
 * (`recent_events`, `list_tasks`) or changes the person (profile and fact
 * writers) is allowed, and nothing that queues or starts browser work, relays to
 * the browser agent, or changes the limits. A tool added later stays out until
 * listed here.
 */
export const CLONE_TEST_TOOLS: readonly string[] = [
  'get_profile',
  'runner_status',
  'get_settings',
  'memory_facts',
  'memory_search',
  'documents_list',
  'goals_list',
  'cases_list',
];

/** Wraps a turn runner so it only ever sees the allowed tools. */
export function restrictTools(turn: TurnRunner): TurnRunner {
  return (input) =>
    turn({ ...input, tools: input.tools.filter((t) => CLONE_TEST_TOOLS.includes(t.name)) });
}

export interface Answer {
  text: string;
  toolsUsed: string[];
  error: string | null;
}

export interface Harness {
  /** Stores the made-up person through the same services the screens use. */
  seed(person: Person): Promise<void>;
  ask(question: Question): Promise<Answer>;
  close(): void;
}

/**
 * The app's own services on a database and vault inside `workDir`, with no
 * HTTP server, no browser and no model download. The browser agent runner is
 * built with a session factory that refuses to start anything.
 */
export function createHarness(workDir: string, turn: TurnRunner): Harness {
  mkdirSync(workDir, { recursive: true, mode: 0o700 });
  const db: DatabaseConnection = openDatabase(join(workDir, 'alter-ego.sqlite'));
  runMigrations(db, allMigrations);
  const vault = new VaultRepository(db);
  const agent = new AgentService(
    new AgentTaskRepository(db),
    new AgentEventRepository(db),
    new AuditRepository(db),
    new EffectLedgerRepository(db),
    createExpertLimits(db, () => new Date()),
    () => new Date(),
  );
  const runner = new AgentRunner(
    agent,
    createExpertBriefs(db, () => new Date()),
    () => {
      throw new Error('the clone test never starts the browser agent');
    },
    new AppMetaRepository(db),
  );
  const knowledge = new KnowledgeService(
    new EntityRepository(db),
    new ClaimRepository(db),
    new RelationshipRepository(db),
    new EvidenceRepository(db),
    vault,
    new ActionRepository(db),
    new DraftRepository(db),
    new CaseRepository(db),
  );
  const documents = new DocumentsService(vault, new VaultStore(join(workDir, 'vault')));
  const embeddings = new EmbeddingService(
    new EmbeddingRepository(db),
    new EmbeddingModelStore(workDir),
  );
  const retrieval = new RetrievalService(
    new SearchRepository(db),
    new EvidenceRepository(db),
    new ClaimRepository(db),
    embeddings,
  );
  // The made-up person has no goals or cases; the chat tools just list nothing.
  const domains = { listGoals: () => [], listCases: () => [] } as unknown as DomainsService;
  const restricted = restrictTools(turn);

  return {
    async seed(person: Person): Promise<void> {
      const owner = knowledge.getOwner(OWNER);
      for (const fact of person.facts) {
        const claim = knowledge.createClaim(OWNER, {
          subjectEntityId: owner.id,
          field: fact.field,
          valueType: fact.valueType,
          value: fact.value,
          sourceKind: 'owner_stated',
          validFrom: null,
          validTo: null,
        });
        const accepted = knowledge.decideClaim(OWNER, claim.id, 'accepted');
        if (fact.correctedValue !== undefined) {
          knowledge.supersedeClaim(OWNER, accepted.id, {
            value: fact.correctedValue,
            valueType: fact.valueType,
            sourceKind: 'owner_stated',
          });
        }
      }
      if (person.profile.length > 0) {
        agent.updateSettings(OWNER, { profile: person.profile.join('\n') });
      }
      for (const doc of person.documents) {
        await documents.upload(OWNER, {
          fileName: doc.fileName,
          mimeType: 'text/plain',
          content: Buffer.from(doc.text, 'utf8'),
        });
      }
      if (person.writingExamples.length > 0) {
        await documents.upload(OWNER, {
          fileName: 'writing-examples.txt',
          mimeType: 'text/plain',
          content: Buffer.from(person.writingExamples.join('\n\n'), 'utf8'),
        });
      }
    },
    async ask(question: Question): Promise<Answer> {
      // A new assistant per question: no conversation carries over.
      const assistant = new AssistantService(
        agent,
        runner,
        restricted,
        knowledge,
        retrieval,
        documents,
        domains,
      );
      assistant.startFresh();
      const before = agent.latestEventId();
      assistant.send(OWNER, question.ask);
      await assistant.idle();
      const events = agent.listEvents(OWNER, { afterId: before, limit: 500 });
      return {
        text: events
          .filter((e) => e.type === 'assistant')
          .map((e) => e.text)
          .join('\n'),
        toolsUsed: events.filter((e) => e.type === 'tool').map((e) => e.text),
        error:
          events
            .filter((e) => e.type === 'error')
            .map((e) => e.text)
            .join('; ') || null,
      };
    },
    close(): void {
      db.close();
    },
  };
}
