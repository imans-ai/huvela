/**
 * Open-tier statistics over retained-restricted records (ADR 0162), through the privacy entry point:
 * a fake workforce-statistics activity that declares `countsInOpenTierStatistics` and a fake notes
 * activity that does not.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classified, idColumn, tenantTable } from '../../../server/db/schema/columns';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { accessLog } from '../../../server/kernel/audit/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import { type OperationContext, defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import {
  type Declaration, admitRead, approveDisposal, countedInStatistics, endPurpose, executeDisposal, objectToStatistics, proposeDisposal,
  registerProcessingDeclarations,
} from '../../../server/kernel/privacy';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createFixtureTables, createTestContext, expectAuditEvent, recordTestAuditEvent } from '../../support';

const day = LocalDate.parse;
const ROOT = fictionalCnpjRoot('privacy-test:statistics');
const ALL: readonly PermissionCode[] = ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve', 'huvela.holds.manage', 'huvela.restricted.view'];
const ACTIVITY = 'fixture-stats.workforce';

const fixtureSpine = tenantTable('fixture_stats_spine', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  unit: classified(text('unit').notNull(), 'employment'),
});

const fixtureNote = tenantTable('fixture_stats_note', {
  personId: idColumn('person_id').notNull(),
  body: classified(text('body').notNull(), 'personal_identity'),
});

const objections: Id[] = [];

const workforce: Declaration = {
  activity: ACTIVITY,
  purposeKey: 'huvela.fixture.workforce',
  dataClasses: ['employment'],
  tables: [fixtureSpine],
  legalBasis: 'legitimate_interest',
  // `br`: 60 months from the end of the relationship.
  retention: 'labour.records',
  countsInOpenTierStatistics: true,
  erase: async (ctx, personId, scope) => {
    await ctx.tx.delete(fixtureSpine).where(and(
      eq(fixtureSpine.organizationId, ctx.organization.id),
      eq(fixtureSpine.personId, personId),
      eq(fixtureSpine.legalEntityId, scope.legalEntityId),
    ));
  },
  onObjection: async (ctx, personId) => {
    objections.push(personId);
    await ctx.tx.delete(fixtureSpine).where(and(eq(fixtureSpine.organizationId, ctx.organization.id), eq(fixtureSpine.personId, personId)));
  },
};

const notes: Declaration = {
  activity: 'fixture-stats.notes',
  purposeKey: 'huvela.fixture.stats_notes',
  dataClasses: ['personal_identity'],
  tables: [fixtureNote],
  legalBasis: 'consent',
  retention: 'social_security.records',
  erase: async () => undefined,
};

let unregister: () => void = () => undefined;

beforeAll(async () => {
  await createFixtureTables({ fixtureSpine, fixtureNote });
  unregister = registerProcessingDeclarations([{ module: 'fixture-stats', declaration: workforce }, { module: 'fixture-stats-notes', declaration: notes }]);
});

afterAll(() => unregister());

const addRow = defineCommand('fixture.addSpineRow', async (ctx, input: { personId: Id; legalEntityId: Id }) => {
  await ctx.tx.insert(fixtureSpine).values({ organizationId: ctx.organization.id, ...input, unit: 'Logística' });
  await recordTestAuditEvent(ctx);
});

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  /** Left in 2020: retained-restricted, due for disposal. */
  readonly ana: Id;
  /** Left this year: retained-restricted, not due. */
  readonly bruno: Id;
  /** Still employed. */
  readonly carla: Id;
}

let companies = 0;

async function world(permissions: readonly PermissionCode[] = ALL): Promise<World> {
  const t = await createTestContext({ permissions });
  companies += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, companies), legalName: `Alfa Estatística ${companies} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const start = day('2015-02-01');
  const ana = t.people.addRelationship({ name: 'Ana Ferraz', legalEntityId: entity.id, start, end: day('2020-01-10') }).personId;
  const bruno = t.people.addRelationship({ name: 'Bruno Lacerda', legalEntityId: entity.id, start }).personId;
  const carla = t.people.addRelationship({ name: 'Carla Nogueira', legalEntityId: entity.id, start }).personId;
  for (const personId of [ana, bruno, carla]) await addRow(t.ctx, { personId, legalEntityId: entity.id });
  await endPurpose(t.ctx, { activity: ACTIVITY, legalEntityId: entity.id, personId: ana, anchor: day('2020-01-10') });
  await endPurpose(t.ctx, { activity: ACTIVITY, legalEntityId: entity.id, personId: bruno, anchor: day('2026-10-01') });
  return { t, legalEntityId: entity.id, ana, bruno, carla };
}

/** The Persons an open-tier statistic over the fake spine counts. */
async function counted(w: World): Promise<Id[]> {
  const rows = await w.t.db.transaction(tx => tx.select({ personId: fixtureSpine.personId }).from(fixtureSpine).where(and(
    eq(fixtureSpine.organizationId, w.t.organization.id),
    countedInStatistics({ ...w.t.ctx, tx, operation: 'fixture.statistic' } as OperationContext, { activity: ACTIVITY, person: fixtureSpine.personId, legalEntity: fixtureSpine.legalEntityId }),
  )));
  return rows.map(row => row.personId).sort();
}

async function failure(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

const read = (w: World, who: TestContext, personId: Id, options: { aggregate?: boolean; activity?: string } = {}) =>
  admitRead(who.ctx, { activity: options.activity ?? ACTIVITY, legalEntityId: w.legalEntityId, personId, dataClasses: ['employment'], ...(options.aggregate ? { aggregate: true } : {}) });

describe('retained-restricted records in open-tier statistics', () => {
  it('refuses a person-level read and admits a declared aggregate read of the same record', async () => {
    const w = await world();
    const reader = await w.t.asUser({ id: 'user-analyst' }, { permissions: ['huvela.privacy.view'] });
    expect((await failure(read(w, reader, w.ana))).code).toBe('no_permission');
    expect(await read(w, reader, w.ana, { aggregate: true })).toEqual({ state: 'retained_restricted' });
    expect(await read(w, reader, w.carla, { aggregate: true })).toEqual({ state: 'active' });
    // An aggregate read shows no person, so it writes no access log.
    const logged = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.rule, 'privacy.restricted')));
    expect(logged).toEqual([]);
  });

  it('admits an aggregate read only of an activity that declares it', async () => {
    const w = await world();
    expect(await failure(read(w, w.t, w.ana, { aggregate: true, activity: notes.activity })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.privacy.errors.not_counted_in_statistics' });
    expect(() => countedInStatistics(w.t.ctx as OperationContext, { activity: notes.activity, person: fixtureNote.personId })).toThrow();
  });

  it('counts active and retained-restricted records and leaves out a disposed one', async () => {
    const w = await world();
    expect(await counted(w)).toEqual([w.ana, w.bruno, w.carla].sort());
    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    expect(batch.items.map(item => item.personId)).toEqual([w.ana]);
    await approveDisposal(w.t.ctx, { batchId: batch.id, reason: 'Retention ended' });
    await executeDisposal(w.t.ctx, { batchId: batch.id });
    // Disposal is unchanged: the owner's erase handler deleted the rows with the record.
    const rows = await w.t.db.select().from(fixtureSpine).where(eq(fixtureSpine.organizationId, w.t.organization.id));
    expect(rows.map(row => row.personId).sort()).toEqual([w.bruno, w.carla].sort());
    expect(await counted(w)).toEqual([w.bruno, w.carla].sort());
    expect((await failure(read(w, w.t, w.ana, { aggregate: true }))).code).toBe('not_found');
  });

  it('removes an objecting subject from new computations and runs the activity\'s handler', async () => {
    const w = await world();
    objections.length = 0;
    const view = await expectAuditEvent(w.t, { action: 'privacy.statistics_objection.recorded' }, () => objectToStatistics(w.t.ctx, { activity: ACTIVITY, personId: w.bruno }));
    expect(view).toMatchObject({ activity: ACTIVITY, personId: w.bruno });
    expect(objections).toEqual([w.bruno]);
    expect(await counted(w)).toEqual([w.ana, w.carla].sort());
    expect(await failure(read(w, w.t, w.bruno, { aggregate: true })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.privacy.errors.objected_to_statistics' });
    // A row the owner writes later stays out too: the objection, not the owner's rows, decides.
    await addRow(w.t.ctx, { personId: w.bruno, legalEntityId: w.legalEntityId });
    expect(await counted(w)).toEqual([w.ana, w.carla].sort());
  });

  it('takes an objection once, needs the Permission and an activity that counts', async () => {
    const w = await world();
    await objectToStatistics(w.t.ctx, { activity: ACTIVITY, personId: w.carla });
    objections.length = 0;
    await expectAuditEvent(w.t, { action: 'privacy.statistics_objection.repeated' }, () => objectToStatistics(w.t.ctx, { activity: ACTIVITY, personId: w.carla }));
    expect(objections).toEqual([]);
    const viewer = await w.t.asUser({ id: 'user-viewer' }, { permissions: ['huvela.privacy.view'] });
    expect((await failure(objectToStatistics(viewer.ctx, { activity: ACTIVITY, personId: w.ana }))).code).toBe('no_permission');
    expect((await failure(objectToStatistics(w.t.ctx, { activity: notes.activity, personId: w.ana }))).i18nKey).toBe('huvela.privacy.errors.not_counted_in_statistics');
    expect((await failure(objectToStatistics(w.t.ctx, { activity: 'nobody.nothing', personId: w.ana }))).i18nKey).toBe('huvela.privacy.errors.unknown_activity');
  });

  it('never counts across Organizations', async () => {
    const w = await world();
    await objectToStatistics(w.t.ctx, { activity: ACTIVITY, personId: w.carla });
    const other = await w.t.otherOrganization({ permissions: ALL });
    expect(await read(w, other, w.carla, { aggregate: true })).toEqual({ state: 'active' });
  });
});
