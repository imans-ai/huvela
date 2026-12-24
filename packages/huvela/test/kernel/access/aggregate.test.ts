/**
 * Aggregate reads through the access module's entry point (ADR 0161): an Aggregate Entitlement
 * opens a Metric over its Grant's population and never a row, and never combines with a row-level
 * class in one evaluation; `covers` holds for a whole scope and not for a part; the Access
 * Signature changes when a Grant or a rule's result does and not otherwise; the manager exit
 * predicate counts the window's leavers of the manager's own line; break-glass carries neither the
 * diversity code nor an aggregate code; an aggregate read is logged as such.
 */
import { and, count, eq, inArray, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DataClass } from '../../../server/db/schema/columns';
import {
  type AccessScope, accessSignature, covers, createProfile, endGrant, grantAccess, managerExitPredicate, openBreakGlass, population, readAggregate,
  readWithAccess, registerManagerExits,
} from '../../../server/kernel/access';
import { accessLog } from '../../../server/kernel/audit/schema';
import { type OperationContext, defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import {
  TEST_NOW, type TestContext, accessAdministrator, createFixtureTables, createTestContext, linkFor, seen, testLegalEntities, testSubjectKind,
} from '../../support';
import { accessSampleRecord } from './sample';

beforeAll(async () => {
  await createFixtureTables({ accessSampleRecord });
});

const day = (text: string) => LocalDate.parse(text);
const START = day('2024-01-02');
const VIEW = 'huvela.insights.view';
const COST = 'huvela.people_cost.view';
const DIVERSITY = 'huvela.insights.diversity_view';
const GUARDED = 'huvela.insights.aggregate_guarded';

/** Runs `run` inside a query of `user`'s, as an area's entry point would. */
const probe = defineQuery('sample.accessProbe', async (ctx, input: { run: (ctx: OperationContext) => Promise<unknown> }) => input.run(ctx));
const within = <T>(user: TestContext, run: (ctx: OperationContext) => Promise<T>): Promise<T> => probe(user.ctx, { run }) as Promise<T>;

const subject = { person: accessSampleRecord.personId, relationship: accessSampleRecord.relationshipId, legalEntity: accessSampleRecord.legalEntityId };

/**
 * An Organization with two Legal Entities, two people in the first and one in the second, a pay
 * record of each, and an analyst who signed in with every Host Permission and no Grant yet.
 */
async function arrange(options: { clock?: ReturnType<typeof manualClock> } = {}) {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  const [first, second] = await testLegalEntities(t, 2);
  const entities = { a: first!, b: second! };
  const unit = { a1: newId() };
  const people = {
    ana: t.people.addRelationship({ name: 'Ana Aguiar', legalEntityId: entities.a, start: START }),
    abel: t.people.addRelationship({ name: 'Abel Antunes', legalEntityId: entities.a, start: START }),
    bia: t.people.addRelationship({ name: 'Bia Barros', legalEntityId: entities.b, start: START }),
  };
  const salaries = { ana: '1000', abel: '2000', bia: '4000' };
  for (const key of ['ana', 'abel', 'bia'] as const) {
    const who = people[key];
    await t.db.insert(accessSampleRecord).values({
      organizationId: t.organization.id,
      personId: who.personId,
      relationshipId: who.relationshipId,
      legalEntityId: who.legalEntityId,
      name: who.personId,
      salary: salaries[key],
    });
  }
  const analyst = await t.asUser({ id: 'analyst', name: 'Analista de Pessoas' }, { permissions: 'all' });
  await seen(analyst);
  const admin = await accessAdministrator(t);
  return { t, admin, analyst, entities, unit, people };
}

type Arranged = Awaited<ReturnType<typeof arrange>>;

let profiles = 0;

/** Gives `userId` a Grant of a profile made for it, with Aggregate Entitlements when asked. */
async function give(a: Arranged, userId: string, grant: {
  capabilities: readonly string[];
  dataClasses: readonly DataClass[];
  aggregateEntitlements?: readonly string[];
  legalEntityIds?: readonly Id[] | null;
  unitIds?: readonly Id[] | null;
}) {
  profiles += 1;
  const profile = await createProfile(a.admin.ctx, {
    name: `Aggregate profile ${profiles}`,
    capabilities: grant.capabilities,
    dataClasses: grant.dataClasses,
    aggregateEntitlements: grant.aggregateEntitlements ?? [],
  });
  return grantAccess(a.admin.ctx, {
    userId,
    profileId: profile.id,
    legalEntityIds: grant.legalEntityIds ?? null,
    unitIds: grant.unitIds ?? null,
    justification: 'Test Grant across Legal Entities',
    reason: 'Test Grant',
  });
}

/** The total pay of the records the access module lets the aggregate reach, and its basis. */
async function totalPay(user: TestContext, options: { entitlement?: PermissionCode | null; scope?: AccessScope | null; classes?: readonly DataClass[] } = {}) {
  const result = await within(user, ctx => readAggregate(ctx, {
    capability: VIEW,
    entitlement: options.entitlement === undefined ? COST : options.entitlement,
    classes: options.classes ?? ['compensation'],
    subject,
    subjectKind: testSubjectKind,
    scope: options.scope ?? null,
    describe: { metric: 'test.total_pay' },
    query: async ({ where }) => {
      const [row] = await ctx.tx.select({ total: sql<string>`coalesce(sum(${accessSampleRecord.salary}::numeric), 0)::text` })
        .from(accessSampleRecord)
        .where(and(eq(accessSampleRecord.organizationId, user.organization.id), where));
      return Number(row?.total ?? 0);
    },
  }));
  return { basis: result.basis, total: result.value, allowedBy: result.allowedBy };
}

/** The pay records a row-level read under `capability` returns, with their salary when kept. */
async function rowsUnder(user: TestContext, capability: PermissionCode) {
  const rows = await within(user, ctx => readWithAccess(ctx, {
    capability,
    subjectKind: testSubjectKind,
    subject,
    tables: accessSampleRecord,
    query: ({ where, select }) => ctx.tx.select({ id: accessSampleRecord.id, salary: accessSampleRecord.salary, ...select })
      .from(accessSampleRecord)
      .where(and(eq(accessSampleRecord.organizationId, user.organization.id), where)),
  }));
  return rows.map(row => row.salary ?? null);
}

/**
 * The analyst holds an Aggregate Entitlement over the first Legal Entity (pay 1000 + 2000) and the
 * pay class row-level over the second (pay 4000): what one aggregate read reaches, by its scope.
 */
const COMBINATION_CASES: readonly {
  readonly name: string;
  /** The Legal Entities of the scope (none: the Organization); absent: no scope. */
  readonly scope?: readonly ('a' | 'b')[];
  readonly reads: 'refused' | { readonly basis: 'row_level' | 'aggregate'; readonly total: number; readonly under: 'entitled' | 'rowLevel' };
}[] = [
  { name: 'without a scope: the rows the analyst may read, nothing of the entitlement\'s', reads: { basis: 'row_level', total: 4000, under: 'rowLevel' } },
  { name: 'the row-level Legal Entity: its rows', scope: ['b'], reads: { basis: 'row_level', total: 4000, under: 'rowLevel' } },
  { name: 'the entitled Legal Entity: the entitlement alone', scope: ['a'], reads: { basis: 'aggregate', total: 3000, under: 'entitled' } },
  { name: 'both Legal Entities: neither Grant alone covers them', scope: ['a', 'b'], reads: 'refused' },
  { name: 'the Organization: neither Grant covers it', scope: [], reads: 'refused' },
];

describe('access cases: an Aggregate Entitlement', () => {
  it('opens the Metric over its Grant\'s population, and no row', async () => {
    const a = await arrange();
    const grant = await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory'], aggregateEntitlements: [COST], legalEntityIds: [a.entities.a] });
    expect(grant.aggregateEntitlements).toEqual([COST]);
    expect(await totalPay(a.analyst)).toEqual({ basis: 'aggregate', total: 3000, allowedBy: [{ grantId: grant.id }] });
    // The entitlement is no capability: nothing is read row by row under it, and the engine's own
    // capability gives the rows without their pay.
    expect(await rowsUnder(a.analyst, COST)).toEqual([]);
    expect(await rowsUnder(a.analyst, VIEW)).toEqual([null, null]);
  });

  describe('never combines with a row-level class: one basis per evaluation, one Grant per scope', () => {
    for (const item of COMBINATION_CASES) {
      it(item.name, async () => {
        const a = await arrange();
        const grants = {
          entitled: await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory'], aggregateEntitlements: [COST], legalEntityIds: [a.entities.a] }),
          rowLevel: await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory', 'compensation'], legalEntityIds: [a.entities.b] }),
        };
        let scope: AccessScope | null = null;
        if (item.scope) scope = item.scope.length === 0 ? {} : { legalEntityIds: item.scope.map(key => a.entities[key]) };
        const read = totalPay(a.analyst, { scope });
        if (item.reads === 'refused') {
          await expect(read).rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.access.errors.aggregate_not_covered' });
          return;
        }
        expect(await read).toEqual({ basis: item.reads.basis, total: item.reads.total, allowedBy: [{ grantId: grants[item.reads.under].id }] });
      });
    }
  });

  it('is refused without the entitlement or the capability', async () => {
    const a = await arrange();
    await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory'], aggregateEntitlements: [COST] });
    await expect(totalPay(a.analyst, { entitlement: null })).rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.access.errors.aggregate_not_covered' });
    await expect(totalPay(a.analyst, { entitlement: 'huvela.performance.aggregate' })).rejects.toMatchObject({ code: 'no_access' });
    const bare = await a.t.asUser({ id: 'analyst' }, { permissions: [VIEW] });
    await expect(totalPay(bare)).rejects.toMatchObject({ code: 'no_access' });
    const none = await a.t.asUser({ id: 'analyst' }, { permissions: [] });
    await expect(totalPay(none)).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('logs an aggregate read as such, naming no subject, and only for sensitive classes', async () => {
    const a = await arrange();
    const grant = await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory', 'employment'], aggregateEntitlements: [COST] });
    await totalPay(a.analyst);
    await totalPay(a.analyst, { entitlement: null, classes: ['employment'] });
    const rows = await a.t.db.select().from(accessLog).where(eq(accessLog.organizationId, a.t.organization.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      access: 'aggregate',
      dataClass: 'compensation',
      grantId: grant.id,
      actorId: 'analyst',
      subjectCount: 0,
      subjectIds: [],
      query: { capability: VIEW, entitlement: COST, basis: 'aggregate', metric: 'test.total_pay' },
    });
  });
});

/** How many records the population of the aggregate code `GUARDED` reaches for the analyst. */
const guardedCount = (a: Arranged) => within(a.analyst, async (ctx) => {
  const where = await population(ctx, { capability: GUARDED, subject });
  const [row] = await ctx.tx.select({ n: count() }).from(accessSampleRecord).where(and(eq(accessSampleRecord.organizationId, a.t.organization.id), where));
  return row?.n ?? 0;
});

describe('access cases: break-glass and the aggregate and diversity codes', () => {
  const PROFILE = { capabilities: [VIEW, DIVERSITY, GUARDED], dataClasses: ['directory'] as DataClass[], aggregateEntitlements: [COST] };

  it('a standard Grant of the profile carries them', async () => {
    const a = await arrange();
    await give(a, 'analyst', PROFILE);
    expect(await totalPay(a.analyst)).toMatchObject({ basis: 'aggregate', total: 7000 });
    expect(await within(a.analyst, ctx => covers(ctx, { capability: DIVERSITY, scope: {}, classes: [] }))).toBe(true);
    expect(await guardedCount(a)).toBe(3);
  });

  it('a break-glass Grant of the same profile carries none of them', async () => {
    const a = await arrange();
    profiles += 1;
    const profile = await createProfile(a.admin.ctx, { name: `Aggregate profile ${profiles}`, ...PROFILE });
    const grant = await openBreakGlass(a.analyst.ctx, { reason: 'Incidente em produção agora', profileId: profile.id });
    expect(grant.kind).toBe('break_glass');
    await expect(totalPay(a.analyst)).rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.access.errors.aggregate_not_covered' });
    expect(await within(a.analyst, ctx => covers(ctx, { capability: DIVERSITY, scope: {}, classes: [] }))).toBe(false);
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: {}, classes: ['compensation'], entitlement: COST }))).toBe(false);
    expect(await guardedCount(a)).toBe(0);
    // What break-glass is for still works: the engine's own capability over everyone.
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: {}, classes: ['directory'] }))).toBe(true);
  });
});

describe('covers', () => {
  it('holds for a whole scope one Grant contains, never for a part', async () => {
    const a = await arrange();
    await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory', 'compensation'], legalEntityIds: [a.entities.a] });
    const ask = (scope: AccessScope, classes: readonly DataClass[] = ['compensation']) => within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope, classes }));
    expect(await ask({ legalEntityIds: [a.entities.a] })).toBe(true);
    expect(await ask({ legalEntityIds: [a.entities.a], unitIds: [a.unit.a1] })).toBe(true);
    expect(await ask({ legalEntityIds: [a.entities.a, a.entities.b] })).toBe(false);
    expect(await ask({})).toBe(false);
    expect(await ask({ legalEntityIds: [a.entities.a] }, ['compensation', 'performance'])).toBe(false);
  });

  it('a Grant over units covers those units only; a Grant over everyone covers the Organization', async () => {
    const a = await arrange();
    await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory'], unitIds: [a.unit.a1] });
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: { unitIds: [a.unit.a1] }, classes: ['directory'] }))).toBe(true);
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: { legalEntityIds: [a.entities.a] }, classes: ['directory'] }))).toBe(false);
    await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory'] });
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: {}, classes: ['directory'] }))).toBe(true);
  });

  it('an entitlement covers its Grant\'s scope when it is named, and the classes row-level do not', async () => {
    const a = await arrange();
    await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory'], aggregateEntitlements: [COST], legalEntityIds: [a.entities.a] });
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: { legalEntityIds: [a.entities.a] }, classes: ['compensation'], entitlement: COST }))).toBe(true);
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: { legalEntityIds: [a.entities.a] }, classes: ['compensation'] }))).toBe(false);
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: {}, classes: ['compensation'], entitlement: COST }))).toBe(false);
  });

  it('is no without the capability, and the derived rules never cover a scope', async () => {
    const a = await arrange();
    await linkFor(a.t, a.analyst, a.people.ana.personId);
    expect(await within(a.analyst, ctx => covers(ctx, { capability: VIEW, scope: { legalEntityIds: [a.entities.a] }, classes: ['directory'] }))).toBe(false);
    const none = await a.t.asUser({ id: 'analyst' }, { permissions: [] });
    expect(await within(none, ctx => covers(ctx, { capability: VIEW, scope: {}, classes: [] }))).toBe(false);
  });
});

describe('the Access Signature', () => {
  it('changes when a Grant changes, and comes back when the access does', async () => {
    const clock = manualClock(TEST_NOW);
    const a = await arrange({ clock });
    const before = await within(a.analyst, ctx => accessSignature(ctx));
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    expect(await within(a.analyst, ctx => accessSignature(ctx))).toBe(before);
    const grant = await give(a, 'analyst', { capabilities: [VIEW], dataClasses: ['directory'], aggregateEntitlements: [COST] });
    const granted = await within(a.analyst, ctx => accessSignature(ctx));
    expect(granted).not.toBe(before);
    // Time passing changes nothing.
    clock.advance(Duration.hours(24 * 3));
    expect(await within(a.analyst, ctx => accessSignature(ctx))).toBe(granted);
    await endGrant(a.admin.ctx, { id: grant.id, reason: 'Fim do projeto' });
    expect(await within(a.analyst, ctx => accessSignature(ctx))).toBe(before);
  });

  it('is the same for two users with the same access, and differs with other Host Permissions', async () => {
    const a = await arrange();
    const colleague = await a.t.asUser({ id: 'colleague', name: 'Colega Analista' }, { permissions: 'all' });
    await seen(colleague);
    const content = { capabilities: [VIEW], dataClasses: ['directory'] as DataClass[], legalEntityIds: [a.entities.a] };
    await give(a, 'analyst', content);
    await give(a, 'colleague', content);
    expect(await within(colleague, ctx => accessSignature(ctx))).toBe(await within(a.analyst, ctx => accessSignature(ctx)));
    const narrower = await a.t.asUser({ id: 'colleague' }, { permissions: [VIEW] });
    expect(await within(narrower, ctx => accessSignature(ctx))).not.toBe(await within(a.analyst, ctx => accessSignature(ctx)));
  });

  it('changes when the reporting line\'s result changes', async () => {
    const a = await arrange();
    await linkFor(a.t, a.analyst, a.people.ana.personId);
    const before = await within(a.analyst, ctx => accessSignature(ctx));
    a.t.people.addRelationship({ name: 'Caio Costa', legalEntityId: a.entities.a, start: START, managerId: a.people.ana.relationshipId });
    expect(await within(a.analyst, ctx => accessSignature(ctx))).not.toBe(before);
  });
});

describe('access cases: the manager exit predicate', () => {
  /** The leavers of a window by their manager on their last day, as the people area will answer. */
  function fakeExits(leavers: readonly { relationshipId: Id; managerId: Id | null; end: LocalDate }[]) {
    return registerManagerExits({
      exitsWhere: async (_ctx, { managerRelationshipId, window, column }) => {
        const ids = leavers
          .filter(item => item.managerId === managerRelationshipId && window.from <= item.end && item.end <= window.until)
          .map(item => item.relationshipId);
        return ids.length === 0 ? sql`false` : inArray(column, ids);
      },
    });
  }

  const WINDOW = { from: day('2025-11-15'), until: day('2026-11-14') };

  async function arrangeManager() {
    const a = await arrange();
    const manager = a.people.ana;
    const leaver = (name: string, end: string, managerId: Id | null) => {
      const who = a.t.people.addRelationship({ name, legalEntityId: a.entities.a, start: START, end: day(end), managerId });
      return { relationshipId: who.relationshipId, personId: who.personId, managerId, end: day(end) };
    };
    const leavers = [
      leaver('Dora Duarte', '2026-03-31', manager.relationshipId),
      leaver('Eli Esteves', '2025-06-30', manager.relationshipId),
      leaver('Fabio Faria', '2026-05-31', a.people.abel.relationshipId),
    ];
    const current = a.t.people.addRelationship({ name: 'Gil Gomes', legalEntityId: a.entities.a, start: START, managerId: manager.relationshipId });
    for (const who of [...leavers, current]) {
      await a.t.db.insert(accessSampleRecord).values({ organizationId: a.t.organization.id, personId: who.personId, relationshipId: who.relationshipId, legalEntityId: a.entities.a, name: who.personId });
    }
    const user = await a.t.asUser({ id: 'manager', name: 'Ana Aguiar' }, { permissions: ['huvela.team.use'] });
    await linkFor(a.t, user, manager.personId);
    return { a, manager, leavers, user };
  }

  const leaversCounted = (user: TestContext, managerRelationshipId: Id, window = WINDOW) => within(user, async (ctx) => {
    const where = await managerExitPredicate(ctx, { managerRelationshipId, window, column: accessSampleRecord.relationshipId });
    const rows = await ctx.tx.select({ relationshipId: accessSampleRecord.relationshipId }).from(accessSampleRecord)
      .where(and(eq(accessSampleRecord.organizationId, user.organization.id), where));
    return rows.map(row => row.relationshipId);
  });

  it('counts the leavers of the window who reported to the manager, and nobody else', async () => {
    const { manager, leavers, user } = await arrangeManager();
    const cleanup = fakeExits(leavers);
    try {
      expect(await leaversCounted(user, manager.relationshipId)).toEqual([leavers[0]!.relationshipId]);
    }
    finally {
      cleanup();
    }
  });

  it('is refused for another manager\'s line, a window past today, or without the team capability', async () => {
    const { a, manager, leavers, user } = await arrangeManager();
    const cleanup = fakeExits(leavers);
    try {
      await expect(leaversCounted(user, a.people.abel.relationshipId)).rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.access.errors.not_own_relationship' });
      await expect(leaversCounted(user, manager.relationshipId, { from: WINDOW.from, until: day('2026-12-31') }))
        .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.access.errors.exit_window' });
      await expect(leaversCounted(user, manager.relationshipId, { from: WINDOW.until, until: WINDOW.from })).rejects.toMatchObject({ code: 'invalid_input' });
      const none = await a.t.asUser({ id: 'manager' }, { permissions: [] });
      await expect(leaversCounted(none, manager.relationshipId)).rejects.toMatchObject({ code: 'no_permission' });
    }
    finally {
      cleanup();
    }
  });

  it('returns no leavers from People when the relationships exist only in the fixture port', async () => {
    const { manager, user } = await arrangeManager();
    expect(await leaversCounted(user, manager.relationshipId)).toEqual([]);
  });
});
