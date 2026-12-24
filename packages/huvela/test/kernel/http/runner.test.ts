/**
 * The command and query runners, through the entry points of the example module
 * (`test/support/example`) and a few commands declared here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { HuvelaError } from '../../../server/kernel/errors';
import {
  type Context, createContext, defineCommand, defineContribution, defineQuery, defineTransactionState, registerCommitCheck,
} from '../../../server/kernel/http';
import { people } from '../../../server/kernel/people-port';
import { createFixtureTables, createTestContext, recordTestAuditEvent } from '../../support';
import { createNote, listNotes, renameNote } from '../../support/example';
import { exampleNote } from '../../support/example/schema';

beforeAll(() => createFixtureTables({ exampleNote }));

const titles = async (ctx: Context) => (await listNotes(ctx, {})).map(note => note.title);

describe('a command', () => {
  it('commits everything it did, including the commands it called', async () => {
    const t = await createTestContext();
    const createTwo = defineCommand('test.createTwo', async (ctx, input: { titles: [string, string] }) => {
      await createNote(ctx, { title: input.titles[0] });
      await createNote(ctx, { title: input.titles[1] });
    });
    await createTwo(t.ctx, { titles: ['First', 'Second'] });
    expect(await titles(t.ctx)).toEqual(['First', 'Second']);
  });

  it('rolls back everything when it fails, including the numbers it took', async () => {
    const t = await createTestContext();
    const createThenFail = defineCommand('test.createThenFail', async (ctx) => {
      await createNote(ctx, { title: 'Lost' });
      throw new HuvelaError('domain_rule_violated');
    });
    await expect(createThenFail(t.ctx, {})).rejects.toMatchObject({ code: 'domain_rule_violated' });
    expect(await titles(t.ctx)).toEqual([]);
    expect((await createNote(t.ctx, { title: 'Kept' })).number).toBe('N-2026-0001');
  });

  it('cannot be run from inside a query', async () => {
    const t = await createTestContext();
    const sneaky = defineQuery('test.sneaky', async ctx => createNote(ctx, { title: 'From a query' }));
    await expect(sneaky(t.ctx, {})).rejects.toThrow(/query never changes state/);
    expect(await titles(t.ctx)).toEqual([]);
  });

  it('must compare the expected version it was given', async () => {
    const t = await createTestContext();
    const forgetful = defineCommand('test.forgetful', async () => 'done');
    await expect(forgetful(t.ctx, {}, { expectedVersion: 3 })).rejects.toThrow(/never called ctx.expectVersion/);
    await expect(forgetful(t.ctx, {}, { expectedVersion: -1 })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('accepts any current version when the caller states none', async () => {
    const t = await createTestContext();
    const note = await createNote(t.ctx, { title: 'Draft' });
    await renameNote(t.ctx, { id: note.id, title: 'One' });
    expect((await renameNote(t.ctx, { id: note.id, title: 'Two' })).version).toBe(3);
  });
});

describe('an idempotency key', () => {
  it('returns the first result again without a second effect', async () => {
    const t = await createTestContext();
    const first = await createNote(t.ctx, { title: 'Once' }, { idempotencyKey: 'retry-1' });
    const again = await createNote(t.ctx, { title: 'Once' }, { idempotencyKey: 'retry-1' });
    expect(again).toEqual(first);
    expect(await titles(t.ctx)).toEqual(['Once']);
  });

  it('is refused with different input', async () => {
    const t = await createTestContext();
    await createNote(t.ctx, { title: 'Once' }, { idempotencyKey: 'retry-2' });
    await expect(createNote(t.ctx, { title: 'Other' }, { idempotencyKey: 'retry-2' })).rejects.toMatchObject({ code: 'idempotency_replay' });
  });

  it('is free again after the first attempt rolled back', async () => {
    const t = await createTestContext();
    let fail = true;
    const flaky = defineCommand('test.flaky', async (ctx, input: { title: string }) => {
      const note = await createNote(ctx, input);
      if (fail) throw new Error('connection lost');
      return note;
    });
    await expect(flaky(t.ctx, { title: 'Retry me' }, { idempotencyKey: 'retry-3' })).rejects.toThrow('connection lost');
    fail = false;
    expect((await flaky(t.ctx, { title: 'Retry me' }, { idempotencyKey: 'retry-3' })).title).toBe('Retry me');
    expect(await titles(t.ctx)).toEqual(['Retry me']);
  });

  it('belongs to one Organization and one command', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    await createNote(t.ctx, { title: 'Ours' }, { idempotencyKey: 'shared-key' });
    await createNote(other.ctx, { title: 'Theirs' }, { idempotencyKey: 'shared-key' });
    expect(await titles(other.ctx)).toEqual(['Theirs']);
    const note = (await listNotes(t.ctx, {}))[0]!;
    expect((await renameNote(t.ctx, { id: note.id, title: 'Renamed' }, { idempotencyKey: 'shared-key' })).title).toBe('Renamed');
  });
});

describe('commit checks', () => {
  it('run once before the outermost command commits, and roll it back when they throw', async () => {
    const t = await createTestContext();
    const seen: string[] = [];
    const unregister = registerCommitCheck('test.no-forbidden-titles', async (ctx) => {
      seen.push(ctx.operation);
      if ((await titles(ctx)).includes('Forbidden')) throw new HuvelaError('domain_rule_violated');
    });
    try {
      const createTwo = defineCommand('test.createTwoChecked', async (ctx, input: { title: string }) => {
        await createNote(ctx, { title: 'Allowed' });
        await createNote(ctx, input);
      });
      await createTwo(t.ctx, { title: 'Fine' });
      await expect(createTwo(t.ctx, { title: 'Forbidden' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
      await listNotes(t.ctx, {});
      expect(seen).toEqual(['test.createTwoChecked', 'test.createTwoChecked']);
      expect(await titles(t.ctx)).toEqual(['Allowed', 'Fine']);
    }
    finally {
      unregister();
    }
  });

  it('do not run for an idempotent replay, which changed nothing', async () => {
    const t = await createTestContext();
    const wrote = defineTransactionState('test.wrote', () => ({ notes: 0 }));
    const counted = defineCommand('test.createCounted', async (ctx, input: { title: string }) => {
      wrote.of(ctx).notes += 1;
      return createNote(ctx, input);
    });
    const unregister = registerCommitCheck('test.wrote-something', (ctx) => {
      if (wrote.of(ctx).notes === 0) throw new Error('nothing written');
    });
    try {
      const first = await counted(t.ctx, { title: 'Once' }, { idempotencyKey: 'replay-1' });
      await expect(counted(t.ctx, { title: 'Once' }, { idempotencyKey: 'replay-1' })).resolves.toEqual(first);
    }
    finally {
      unregister();
    }
  });

  it('read the state the transaction gathered', async () => {
    const t = await createTestContext();
    const touched = defineTransactionState('test.touched', () => ({ count: 0 }));
    const unregister = registerCommitCheck('test.touched-once', (ctx) => {
      if (touched.of(ctx).count !== 1) throw new Error(`touched ${touched.of(ctx).count} times`);
    });
    try {
      const touch = defineCommand('test.touch', async (ctx, input: { times: number }) => {
        for (let i = 0; i < input.times; i += 1) touched.of(ctx).count += 1;
        await recordTestAuditEvent(ctx);
      });
      await expect(touch(t.ctx, { times: 1 })).resolves.toBeUndefined();
      await expect(touch(t.ctx, { times: 2 })).rejects.toThrow('touched 2 times');
      await expect(touch(t.ctx, { times: 1 })).resolves.toBeUndefined();
    }
    finally {
      unregister();
    }
  });
});

describe('contributions', () => {
  it('are built lazily, once per request', async () => {
    const t = await createTestContext();
    let builds = 0;
    const greeting = defineContribution('test.greeting', ctx => `hello ${ctx.organization.id} #${++builds}`);
    const read = defineQuery('test.readGreeting', async ctx => greeting.of(ctx));
    expect(builds).toBe(0);
    expect(await read(t.ctx, {})).toBe(`hello ${t.organization.id} #1`);
    expect(await read(t.ctx, {})).toBe(`hello ${t.organization.id} #1`);
    const other = await t.otherOrganization();
    expect(await read(other.ctx, {})).toBe(`hello ${other.organization.id} #2`);
  });

  it('are not kept when building them failed', async () => {
    const t = await createTestContext();
    let attempts = 0;
    const flaky = defineContribution('test.flaky', async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('not yet');
      return 'ready';
    });
    const read = defineQuery('test.readFlaky', async ctx => flaky.of(ctx));
    await expect(read(t.ctx, {})).rejects.toThrow('not yet');
    await expect(read(t.ctx, {})).resolves.toBe('ready');
  });
});

describe('the people port', () => {
  it('is served by the registered adapter (the people area\'s) unless a context is given one', async () => {
    const t = await createTestContext();
    t.people.addRelationship({ name: 'Ana Fake', legalEntityId: 'le' as never, start: '2024-01-02' as never });
    const bare = createContext({ host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs } });
    const ask = defineQuery('test.askPeople', async ctx => people(ctx).search(ctx, { text: 'Ana', on: '2026-11-14' as never }));
    // The people area holds nobody in this Organization; the provided fake does.
    await expect(ask(bare, {})).resolves.toEqual([]);
    await expect(ask(t.ctx, {})).resolves.toEqual([expect.objectContaining({ displayName: 'Ana Fake' })]);
  });
});
