import { afterEach, describe, expect, it } from 'vitest';
import type { ModelChoice } from '@alter-ego/shared';
import {
  allMigrations,
  AppMetaRepository,
  AuditRepository,
  openDatabase,
  runMigrations,
} from '@alter-ego/storage';
import type { AuthorizationContext } from '../src/authorization/authorization-context';
import type { ExpertRegistry } from '../src/experts/expert-registry';
import type { ClaudeAccount } from '../src/models/claude-code';
import { hasApiKey, loginOf, optionsOf, subscriptionEnv } from '../src/models/claude-code';
import { ModelsService } from '../src/models/models.service';

const OWNER: AuthorizationContext = {
  principal: 'owner',
  purpose: 'test',
  grantee: { kind: 'owner', id: 'owner' },
};
const EMPTY: ModelChoice = { chat: null, experts: null, each: {} };
const option = (id: string) => ({ id, name: id, description: '', older: false });
const SEARCH = { kind: 'linkedin_search', payload: {} } as const;
const READ = { kind: 'gmail_read', payload: {} } as const;

function setup() {
  const db = openDatabase(':memory:');
  runMigrations(db, allMigrations);
  const meta = new AppMetaRepository(db);
  const account: ClaudeAccount = {
    login: 'subscription',
    plan: 'Example Plan',
    models: [option('big'), option('small')],
  };
  const registry = {
    get: (id: string) => (['jobs', 'email'].includes(id) ? {} : null),
  } as unknown as Pick<ExpertRegistry, 'get'>;
  const models = new ModelsService(meta, new AuditRepository(db), registry, () =>
    Promise.resolve(account),
  );
  return { meta, account, models };
}

describe('choosing a model', () => {
  const before = process.env['ALTER_EGO_AGENT_MODEL'];
  afterEach(() => {
    if (before === undefined) delete process.env['ALTER_EGO_AGENT_MODEL'];
    else process.env['ALTER_EGO_AGENT_MODEL'] = before;
  });

  it('uses the standard model until the owner chooses', () => {
    const { models } = setup();
    process.env['ALTER_EGO_AGENT_MODEL'] = 'from-the-start';
    expect(models.forChat()).toBe('from-the-start');
    expect(models.forTask(SEARCH)).toBe('from-the-start');
  });

  it('keeps the chat, all experts and one expert apart', async () => {
    const { models } = setup();
    await models.choose(OWNER, { chat: 'big', experts: 'small', each: { jobs: 'big' } });
    expect(models.forChat()).toBe('big');
    expect(models.forTask(SEARCH)).toBe('big');
    expect(models.forTask(READ)).toBe('small');
  });

  it('refuses a model that is not offered, and keeps the choice before', async () => {
    const { models } = setup();
    await models.choose(OWNER, { ...EMPTY, chat: 'big' });
    await expect(models.choose(OWNER, { ...EMPTY, chat: 'made-up' })).rejects.toThrow('made-up');
    expect(models.forChat()).toBe('big');
  });

  it('lets a chosen model stay when Claude Code does not answer', async () => {
    const { models, account } = setup();
    await models.choose(OWNER, { ...EMPTY, chat: 'big', experts: 'small' });
    account.models = [];
    await models.choose(OWNER, { ...EMPTY, chat: 'big' });
    expect((await models.view(OWNER)).chosen).toEqual({ ...EMPTY, chat: 'big' });
  });

  it('forgets experts that do not exist, and survives a broken entry', async () => {
    const { models, meta } = setup();
    const view = await models.choose(OWNER, { ...EMPTY, each: { gone: 'big', email: 'big' } });
    expect(view.chosen.each).toEqual({ email: 'big' });
    meta.set('models', '{broken');
    expect((await models.view(OWNER)).chosen).toEqual(EMPTY);
  });

  it('is for the owner only', async () => {
    const { models } = setup();
    await expect(models.view({ ...OWNER, principal: 'agent' as never })).rejects.toThrow();
  });
});

describe('the subscription', () => {
  it('never passes on an API key, another address or another provider', () => {
    const env = subscriptionEnv({
      PATH: '/bin',
      HOME: '/home/example',
      ANTHROPIC_API_KEY: 'x',
      ANTHROPIC_AUTH_TOKEN: 'x',
      ANTHROPIC_BASE_URL: 'x',
      CLAUDE_CODE_USE_BEDROCK: '1',
      CLAUDECODE: '1',
      CLAUDE_CONFIG_DIR: '/login',
      CLAUDE_CODE_OAUTH_TOKEN: 'login',
    });
    expect(env).toEqual({
      PATH: '/bin',
      HOME: '/home/example',
      CLAUDE_CONFIG_DIR: '/login',
      CLAUDE_CODE_OAUTH_TOKEN: 'login',
    });
    expect(hasApiKey({ ANTHROPIC_API_KEY: 'x' })).toBe(true);
    expect(hasApiKey({})).toBe(false);
  });

  it('knows a subscription from an API key and from no login', () => {
    expect(loginOf({ subscriptionType: 'Example Plan', apiProvider: 'firstParty' })).toBe(
      'subscription',
    );
    expect(loginOf({ tokenSource: 'none', apiProvider: 'firstParty' })).toBe('signed_out');
    expect(loginOf({ tokenSource: 'none', apiKeySource: '/login managed key' })).toBe('api_key');
  });

  it('shows each model once and knows the older ones', () => {
    const row = (value: string, resolvedModel: string) => ({
      value,
      resolvedModel,
      displayName: value,
      description: '',
    });
    expect(
      optionsOf([
        row('default', 'm-2'),
        row('big', 'm-2'),
        row('claude-m-2', 'm-2'),
        row('claude-m-1', 'm-1'),
      ]).map((m) => [m.id, m.name, m.older]),
    ).toEqual([
      ['m-2', 'big', false],
      ['m-1', 'claude-m-1', true],
    ]);
  });
});
