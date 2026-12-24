/**
 * The demo runner through its interface: it loads the story into an empty Organization once, in
 * dependency order, after the reference defaults, and refuses production, a demo Organization and
 * an Organization that already holds data. A seed writes the story's past through its commands
 * with `at`, and their audit events carry that past instant; it reads as a persona with
 * `asPersona`, inside the load only.
 */
import { and, asc, eq } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { idColumn, tenantTable } from '../../server/db/schema/columns';
import { exemptFromAudit } from '../../server/kernel/audit';
import { auditEvent } from '../../server/kernel/audit/schema';
import { asPersona, at, type DemoSeed, type DemoStory } from '../../server/demo';
import { castPeoplePort } from '../../server/demo/cast-people-port';
import { demo as accessDemo } from '../../server/kernel/access/demo';
import { demo as structureDemo } from '../../server/kernel/structure/demo';
import { SeedOrderError } from '../../server/demo/domain/order';
import { bindStory } from '../../server/demo/domain/story';
import { type DemoSeedEntry, ensureDemoLoaded, loadDemo } from '../../server/demo/runner';
import { demoSeeds } from '../../server/demo/seeds';
import { story } from '../../server/demo/story';
import { createContext, defineCommand, defineQuery, enableDemoInstallation, withActor, withClock } from '../../server/kernel/http';
import { providePeoplePort } from '../../server/kernel/people-port';
import { defineDefaults, demoMarker, isDemoOrganization, registerDefaults, registerExistingDataProbe } from '../../server/kernel/seeding';
import { type Id, deterministicId } from '../../server/kernel/ids';
import { Instant, LocalDate, fixedClock } from '../../server/kernel/time';
import { TEST_NOW, type TestContext, createFixtureTables, createTestContext, expectAuditEvent, recordTestAuditEvent } from '../support';
import { registerDemoDefaults } from '../support/demo';
import { privacyDeclarations } from '../../server/composition';
import { registerProcessingDeclarations } from '../../server/kernel/privacy';

/** A fixture module whose entry point the seeds call, as an area's seed calls its own. */
const fixtureFact = tenantTable('fixture_demo_fact', {
  subjectId: idColumn('subject_id').notNull(),
  label: text('label').notNull(),
});

const recordFact = defineCommand('fixture.recordFact', async (ctx, input: { subjectId: DemoStory['legalEntities'][number]['id']; label: string }) => {
  exemptFromAudit(ctx, { reason: 'test fixture' });
  await ctx.tx.insert(fixtureFact).values({ organizationId: ctx.organization.id, ...input });
});
const facts = defineQuery('fixture.facts', async ctx => ctx.tx.select({ subjectId: fixtureFact.subjectId, label: fixtureFact.label })
  .from(fixtureFact).where(eq(fixtureFact.organizationId, ctx.organization.id)).orderBy(asc(fixtureFact.createdAt), asc(fixtureFact.label)));

const ran: string[] = [];

const structureSeed: DemoSeed = {
  dependsOn: [],
  async seed(ctx, story) {
    ran.push('fixture-structure');
    for (const entity of story.legalEntities) await recordFact(ctx, { subjectId: entity.id, label: entity.legalName });
  },
};
const peopleSeed: DemoSeed = {
  dependsOn: ['fixture-structure'],
  async seed(ctx, story) {
    ran.push('fixture-people');
    const manager = story.persona('manager');
    await recordFact(ctx, { subjectId: manager.relationshipId, label: `persona manager since ${story.relationship(manager.relationshipKey).start}` });
    await recordFact(ctx, { subjectId: story.id('fixture-people:note'), label: `anchor ${story.anchor}` });
  },
};

/** The people seed is listed first; it depends on the structure seed, which must run before it. */
const seeds: DemoSeedEntry[] = [
  { module: 'fixture-people', demo: peopleSeed },
  { module: 'fixture-idle', demo: null },
  { module: 'fixture-structure', demo: structureSeed },
];

beforeAll(() => createFixtureTables({ fixtureFact }));
afterEach(() => {
  ran.length = 0;
  vi.unstubAllEnvs();
  enableDemoInstallation(undefined);
});

describe('loading the demo story', () => {
  it('loads only one story when independent callers race to load an Organization', async () => {
    const t = await createTestContext();
    const results = await Promise.all([loadDemo(t.ctx, { seeds }), loadDemo(t.ctx, { seeds })]);
    expect(results.map(result => result.status).sort()).toEqual(['already_demo', 'loaded']);
    expect(ran).toEqual(['fixture-structure', 'fixture-people']);
  });

  it('seeds an empty Organization once, in dependency order, relative to today', async () => {
    const t = await createTestContext();
    const result = await loadDemo(t.ctx, { seeds });
    expect(result).toEqual({ status: 'loaded', anchor: '2026-11-14', modules: ['fixture-structure', 'fixture-people'] });
    expect(ran).toEqual(['fixture-structure', 'fixture-people']);
    expect(await isDemoOrganization(t.ctx)).toBe(true);

    const loaded = await facts(t.ctx, {});
    expect(loaded.map(fact => fact.label)).toEqual(expect.arrayContaining([
      'Taruvel Indústria e Comércio S.A.', 'Taruvel Logística Ltda.', 'Taruvel Europa, Unipessoal Lda.', 'anchor 2026-11-14',
    ]));
    expect(loaded).toHaveLength(5);

    expect(await loadDemo(t.ctx, { seeds })).toEqual({ status: 'already_demo', anchor: '2026-11-14' });
    expect(ran).toEqual(['fixture-structure', 'fixture-people']);
    expect(await facts(t.ctx, {})).toEqual(loaded);
  });

  it('gives the same records the same ids in an Organization, and other ids in another', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    await loadDemo(t.ctx, { seeds });
    await loadDemo(other.ctx, { seeds });
    const mine = (await facts(t.ctx, {})).map(fact => fact.subjectId);
    const theirs = (await facts(other.ctx, {})).map(fact => fact.subjectId);
    expect(mine).toHaveLength(theirs.length);
    expect(mine.filter(id => theirs.includes(id))).toEqual([]);
  });

  it('records the audit event of marking the Organization as a demo Organization', async () => {
    const t = await createTestContext();
    await expectAuditEvent(t, {
      action: 'seeding.demo_marker.created',
      subject: { kind: 'seeding_demo_marker' },
      changed: [{ field: 'seeding_demo_marker.anchor_date', to: '2026-11-14' }, { field: 'seeding_demo_marker.group_name', to: 'Grupo Taruvel' }],
    }, () => loadDemo(t.ctx, { seeds }));
  });

  it('keeps the anchor inside dataset coverage', async () => {
    const t = await createTestContext({ clock: fixedClock(Instant.parse('2031-05-01T12:00:00.000Z')) });
    expect(await loadDemo(t.ctx, { seeds })).toMatchObject({ status: 'loaded', anchor: '2027-12-31' });
    expect(await demoMarker(t.ctx, {})).toEqual({ anchor: '2027-12-31', groupName: 'Grupo Taruvel', storyVersion: 1 });
  });

  it('takes the anchor from the day in São Paulo', async () => {
    const t = await createTestContext({ clock: fixedClock(Instant.parse('2026-11-15T01:30:00.000Z')) });
    expect(await loadDemo(t.ctx, { seeds })).toMatchObject({ anchor: '2026-11-14' });
  });

  it('refuses the runtime flag alone in an ordinary production build and writes nothing', async () => {
    const t = await createTestContext();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NUXT_HUVELA_DEMO', 'on');
    await expect(loadDemo(t.ctx, { seeds })).rejects.toMatchObject({ code: 'unsupported' });
    vi.unstubAllEnvs();
    expect(ran).toEqual([]);
    expect(await isDemoOrganization(t.ctx)).toBe(false);
    expect(await facts(t.ctx, {})).toEqual([]);
  });

  it('requires runtime opt-in in a demo build and limits seed authority to the load transaction', async () => {
    const t = await createTestContext();
    vi.stubEnv('NODE_ENV', 'production');
    enableDemoInstallation(undefined);
    await expect(loadDemo(t.ctx, { seeds })).rejects.toMatchObject({ code: 'unsupported' });
    expect(await isDemoOrganization(t.ctx)).toBe(false);

    enableDemoInstallation('on');
    const actor = { kind: 'user', userId: 'fictional', name: 'Fictional User' } as const;
    const clock = fixedClock(Instant.parse('2026-06-14T15:30:00.000Z'));
    expect(() => withActor(t.ctx, actor, [])).toThrow();
    expect(() => withClock(t.ctx, clock)).toThrow();
    const dated: DemoSeed = { dependsOn: [], async seed(ctx, story) {
      const as = withActor(withClock(ctx, clock), actor, []);
      expect(as.actor).toEqual(actor);
      expect(as.clock.now()).toBe(clock.now());
      await recordFact(as, { subjectId: story.id('dated'), label: 'opted in' });
    } };
    await expect(loadDemo(t.ctx, { seeds: [{ module: 'dated', demo: dated }] })).resolves.toMatchObject({ status: 'loaded' });
    expect(await facts(t.ctx, {})).toEqual([expect.objectContaining({ label: 'opted in' })]);
  });

  it('leaves an Organization that already holds data alone', async () => {
    const t = await createTestContext();
    const off = registerExistingDataProbe('structure.hasLegalEntity', async () => true);
    try {
      expect(await loadDemo(t.ctx, { seeds })).toEqual({ status: 'holds_data', probes: ['structure.hasLegalEntity'] });
    }
    finally {
      off();
    }
    expect(ran).toEqual([]);
    expect(await isDemoOrganization(t.ctx)).toBe(false);
  });

  it('rolls everything back when a seed fails, so a later run starts clean', async () => {
    const t = await createTestContext();
    const failing = async () => {
      throw new Error('seed failed');
    };
    const broken: DemoSeedEntry = { module: 'fixture-broken', demo: { dependsOn: ['fixture-structure'], seed: failing } };
    await expect(loadDemo(t.ctx, { seeds: [...seeds, broken] })).rejects.toThrow('seed failed');
    expect(await isDemoOrganization(t.ctx)).toBe(false);
    expect(await facts(t.ctx, {})).toEqual([]);
    expect(await loadDemo(t.ctx, { seeds })).toMatchObject({ status: 'loaded' });
  });

  it('waits for nothing on a listed module whose seed is null, and still refuses an unknown one', async () => {
    const t = await createTestContext();
    const waiting: DemoSeedEntry = {
      module: 'fixture-waiting',
      demo: {
        dependsOn: ['fixture-idle', 'fixture-structure'],
        seed: async () => {
          ran.push('fixture-waiting');
        },
      },
    };
    expect(await loadDemo(t.ctx, { seeds: [waiting, ...seeds] })).toMatchObject({ status: 'loaded', modules: ['fixture-structure', 'fixture-waiting', 'fixture-people'] });
    const other = await createTestContext();
    const typo: DemoSeedEntry = { module: 'fixture-typo', demo: { dependsOn: ['fixture-structur'], seed: async () => {} } };
    await expect(loadDemo(other.ctx, { seeds: [...seeds, typo] })).rejects.toThrow(/fixture-structur, which has no demo seed/);
  });

  it('reports a cycle before writing anything', async () => {
    const t = await createTestContext();
    const cyclic: DemoSeedEntry[] = [
      { module: 'fixture-a', demo: { dependsOn: ['fixture-b'], seed: async () => {} } },
      { module: 'fixture-b', demo: { dependsOn: ['fixture-a'], seed: async () => {} } },
    ];
    await expect(loadDemo(t.ctx, { seeds: cyclic })).rejects.toBeInstanceOf(SeedOrderError);
    expect(await isDemoOrganization(t.ctx)).toBe(false);
  });

  it('inserts the reference defaults before any seed runs', async () => {
    const t = await createTestContext();
    const order: string[] = [];
    const insert = async () => {
      order.push('defaults');
    };
    const seed = async () => {
      order.push('seed');
    };
    const off = registerDefaults('fixture-defaults', defineDefaults([{ key: 'profile', version: 1, insert }]));
    try {
      await loadDemo(t.ctx, { seeds: [{ module: 'fixture-check', demo: { dependsOn: [], seed } }] });
    }
    finally {
      off();
    }
    expect(order).toEqual(['defaults', 'seed']);
  });

  it('runs every module\'s seed by default, once per Organization in this process', async () => {
    const undoDefaults = registerDemoDefaults();
    const undoPrivacy = registerProcessingDeclarations(privacyDeclarations);
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    const [first, second] = await Promise.all([ensureDemoLoaded(ctx), ensureDemoLoaded(ctx)]).finally(() => {
      undoPrivacy();
      undoDefaults();
    });
    // Every module whose seed is filled in, whatever their order.
    const seeded = demoSeeds.filter(entry => entry.demo !== null).map(entry => entry.module);
    expect(first).toEqual({ status: 'loaded', anchor: '2026-11-14', modules: expect.arrayContaining(seeded) });
    expect(first?.status === 'loaded' && first.modules).toHaveLength(seeded.length);
    expect(second).toBe(first);
    expect(await isDemoOrganization(t.ctx)).toBe(true);
  }, 1_500_000); // This runs the same full seed set as full-story.test.ts.
});

describe('writing the story\'s past', () => {
  /** A command that records what its clock read, and audits it, as an area's command would. */
  const recordDatedFact = defineCommand('fixture.recordDatedFact', async (ctx, input: { subjectId: Id; label: string }) => {
    await ctx.tx.insert(fixtureFact).values({ organizationId: ctx.organization.id, subjectId: input.subjectId, label: `${input.label} at ${ctx.clock.now()}` });
    await recordTestAuditEvent(ctx, 'fixture.dated_fact.recorded');
  });

  const datedEvents = async (t: TestContext) => (await t.db.select({ occurredAt: auditEvent.occurredAt }).from(auditEvent)
    .where(and(eq(auditEvent.organizationId, t.organization.id), eq(auditEvent.action, 'fixture.dated_fact.recorded')))
    .orderBy(asc(auditEvent.occurredAt))).map(event => event.occurredAt);

  /** A survey-like life cycle: opened six months before the anchor, closed five months before, then a fact of today. */
  const pastSeed: DemoSeed = {
    dependsOn: ['fixture-structure'],
    async seed(ctx, story) {
      ran.push('fixture-past');
      const subjectId = story.id('fixture-past:round');
      await at(ctx, story.date({ months: -6 }), past => recordDatedFact(past, { subjectId, label: 'opened' }));
      await at(ctx, Instant.parse('2026-06-14T15:30:00.000Z'), past => recordDatedFact(past, { subjectId, label: 'closed' }));
      await recordDatedFact(ctx, { subjectId, label: 'today' });
    },
  };

  it('writes a record as of a past instant through a command, whose audit event carries that instant, and a second run changes nothing', async () => {
    const t = await createTestContext();
    const result = await loadDemo(t.ctx, { seeds: [{ module: 'fixture-past', demo: pastSeed }, ...seeds] });
    expect(result).toMatchObject({ status: 'loaded', modules: ['fixture-structure', 'fixture-past', 'fixture-people'] });
    expect(ran).toEqual(['fixture-structure', 'fixture-past', 'fixture-people']);

    // A date is 09:00 in São Paulo; the record and its audit event both read the past clock.
    const labels = (await facts(t.ctx, {})).map(fact => fact.label);
    expect(labels).toEqual(expect.arrayContaining([
      'opened at 2026-05-14T12:00:00.000Z', 'closed at 2026-06-14T15:30:00.000Z', `today at ${TEST_NOW}`,
    ]));
    expect(await datedEvents(t)).toEqual(['2026-05-14T12:00:00.000Z', '2026-06-14T15:30:00.000Z', TEST_NOW]);

    const before = await facts(t.ctx, {});
    expect(await loadDemo(t.ctx, { seeds: [{ module: 'fixture-past', demo: pastSeed }, ...seeds] })).toEqual({ status: 'already_demo', anchor: '2026-11-14' });
    expect(await facts(t.ctx, {})).toEqual(before);
    expect(await datedEvents(t)).toHaveLength(3);
  });

  it('reads the innermost instant inside a nested at, and refuses one after the load\'s now even from the past', async () => {
    const t = await createTestContext();
    const nested: DemoSeed = {
      dependsOn: [],
      async seed(ctx, story) {
        const subjectId = story.id('fixture-past:nested');
        await at(ctx, story.date({ months: -6 }), async (past) => {
          await at(past, story.date({ months: -3 }), later => recordDatedFact(later, { subjectId, label: 'nested' }));
          await recordDatedFact(past, { subjectId, label: 'outer' });
        });
      },
    };
    await loadDemo(t.ctx, { seeds: [{ module: 'fixture-nested', demo: nested }] });
    expect(await datedEvents(t)).toEqual(['2026-05-14T12:00:00.000Z', '2026-08-14T12:00:00.000Z']);

    const other = await createTestContext();
    const future: DemoSeed = {
      dependsOn: [],
      async seed(ctx, story) {
        await at(ctx, story.date({ months: -6 }), past => at(past, story.date({ days: 1 }), async () => {}));
      },
    };
    await expect(loadDemo(other.ctx, { seeds: [{ module: 'fixture-future', demo: future }] })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(await isDemoOrganization(other.ctx)).toBe(false);
  });

  it('is refused outside the demo load, so it never backdates a real write', async () => {
    const t = await createTestContext();
    const subjectId = deterministicId('fixture', 'forged');
    const backdate = defineCommand('fixture.backdate', async ctx =>
      at(ctx, Instant.parse('2026-01-01T12:00:00.000Z'), past => recordDatedFact(past, { subjectId, label: 'forged' })));
    await expect(backdate(t.ctx, {})).rejects.toMatchObject({ code: 'unsupported' });
    expect(await facts(t.ctx, {})).toEqual([]);
  });
});

describe('reading as a persona', () => {
  const whoReads = defineQuery('fixture.whoReads', async ctx => ({ actor: ctx.actor, canSelf: ctx.can('huvela.self.use'), canManage: ctx.can('huvela.access.manage') }));

  /** A seed that reads as the HR generalist and keeps what the read saw. */
  const readingSeed = (seen: unknown[]): DemoSeed => ({
    dependsOn: [],
    async seed(ctx, bound) {
      seen.push(await asPersona(ctx, { story: bound, persona: 'hr_generalist', permissions: ['huvela.self.use'] }, as => whoReads(as, {})));
    },
  });

  /** A context whose people port is the cast, as in the development load. */
  async function castContext() {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    return createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  }

  it('reads through an entry point as the persona\'s Host User, with only the Host Permissions given', async () => {
    const ctx = await castContext();
    const seen: unknown[] = [];
    await loadDemo(ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'access', demo: accessDemo },
        { module: 'fixture-reading', demo: readingSeed(seen) },
      ],
    });
    expect(seen).toEqual([{
      actor: { kind: 'user', userId: 'demo-persona:hr_generalist', name: expect.any(String) },
      canSelf: true,
      canManage: false,
    }]);
  });

  it('reads nothing where the persona is not linked to their Person, as in a load without the access seed', async () => {
    const ctx = await castContext();
    const seen: unknown[] = [];
    expect(await loadDemo(ctx, { seeds: [{ module: 'fixture-reading', demo: readingSeed(seen) }] })).toMatchObject({ status: 'loaded' });
    expect(seen).toEqual([null]);
  });

  it('is refused outside the demo load, so it never acts as anyone in a real request', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const s = bindStory(story, { organizationId: t.organization.id, anchor: LocalDate.parse('2026-11-14') });
    const impersonate = defineCommand('fixture.impersonate', async (ctx) => {
      exemptFromAudit(ctx, { reason: 'test fixture' });
      return asPersona(ctx, { story: s, persona: 'hr_generalist', permissions: [] }, as => whoReads(as, {}));
    });
    await expect(impersonate(t.ctx, {})).rejects.toMatchObject({ code: 'unsupported' });
  });
});
