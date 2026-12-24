/**
 * Item clocks, through the privacy kernel's entry point. A fake intranet module
 * keeps a Read Confirmation Request per reader, with the day the reader first opened the
 * announcement; that date is disposed of 90 days after the announcement expires, or 30 days after
 * the reader's last relationship ended, whichever comes first (the days are the test's).
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../server/db/schema/columns';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineCommand } from '../../../server/kernel/http';
import { type Id, type SubjectRef, defineSubjectKind, newId, subjectKinds } from '../../../server/kernel/ids';
import {
  type ClockedItemRef, type Declaration, type ItemClock, approveDisposal, clockedItemOf, defineItemClock, executeDisposal, liftHold, placeHold, proposeDisposal,
  recordItemEvent, registerItemClock, registerProcessingDeclarations, stopItemClock, trackItem,
} from '../../../server/kernel/privacy';
import { mergeRepoints } from '../../../server/kernel/people-port';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, createFixtureTables, createTestContext, expectAuditEvent, recordTestAuditEvent } from '../../support';

const ALL: readonly PermissionCode[] = ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve', 'huvela.holds.manage'];
const day = LocalDate.parse;

const requestKind = defineSubjectKind('fixture_read_request');
const postKind = defineSubjectKind('fixture_post');

// ---------------------------------------------------------------------------------------------
// A fake intranet module

const fixtureReadRequest = tenantTable('fixture_read_request', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  firstOpenedOn: classified(localDateColumn('first_opened_on'), 'intranet_activity'),
});

const readConfirmations: Declaration = {
  activity: 'fixture-intranet.read_confirmations',
  purposeKey: 'huvela.fixture.read_confirmations',
  dataClasses: ['intranet_activity'],
  tables: [fixtureReadRequest],
  legalBasis: 'legitimate_interest',
  retention: 'fixture.read_confirmations',
};

const disposed: ClockedItemRef[] = [];

const firstOpened: ItemClock = defineItemClock({
  key: 'fixture-intranet.first_opened',
  activity: readConfirmations.activity,
  itemKind: requestKind,
  triggers: [{ field: 'expiresOn', afterDays: 90 }, { event: 'relationshipEnded', afterDays: 30 }],
  dispose: async (ctx, item) => {
    disposed.push(item);
    await ctx.tx.update(fixtureReadRequest).set({ firstOpenedOn: null })
      .where(and(eq(fixtureReadRequest.organizationId, ctx.organization.id), eq(fixtureReadRequest.id, item.item.id)));
  },
});

const undo: (() => void)[] = [];

beforeAll(async () => {
  await createFixtureTables({ fixtureReadRequest });
  subjectKinds.register(requestKind, 'fixture-intranet');
  subjectKinds.register(postKind, 'fixture-intranet');
  undo.push(registerProcessingDeclarations([{ module: 'fixture-intranet', declaration: readConfirmations }]));
  undo.push(registerItemClock(firstOpened));
});

afterAll(() => {
  for (const step of undo.reverse()) step();
});

/** The owner's command: a reader opens an announcement that expires on `expiresOn`. */
const openRequest = defineCommand('fixture.openReadRequest', async (ctx, input: { personId: Id; legalEntityId: Id; expiresOn: LocalDate }): Promise<SubjectRef> => {
  const [row] = await ctx.tx.insert(fixtureReadRequest).values({
    organizationId: ctx.organization.id,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    firstOpenedOn: day('2026-09-02'),
  }).returning();
  const item = { kind: requestKind, id: row!.id };
  await trackItem(ctx, { clock: firstOpened, item, legalEntityId: input.legalEntityId, personIds: [input.personId], fields: { expiresOn: input.expiresOn } });
  await recordTestAuditEvent(ctx);
  return item;
});

// ---------------------------------------------------------------------------------------------
// Arrangement

interface World {
  readonly t: TestContext;
  readonly clock: ReturnType<typeof manualClock>;
  readonly entity: Id;
  readonly ana: Id;
  readonly bruno: Id;
}

let companies = 0;

async function world(): Promise<World> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ clock, permissions: ALL });
  companies += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: String(530000000 + companies), legalName: `Gama Comunicação ${companies}, Lda.`, currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  return { t, clock, entity: entity.id, ana: t.people.addPerson({ name: 'Ana Ferraz' }), bruno: t.people.addPerson({ name: 'Bruno Leal' }) };
}

const on = (w: World, value: string) => w.clock.set(Instant.parse(`${value}T12:00:00.000Z`));

async function failure(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

async function firstOpenedOf(w: World, item: SubjectRef): Promise<LocalDate | null> {
  const [row] = await w.t.db.select({ firstOpenedOn: fixtureReadRequest.firstOpenedOn }).from(fixtureReadRequest).where(eq(fixtureReadRequest.id, item.id));
  return row?.firstOpenedOn ?? null;
}

// ---------------------------------------------------------------------------------------------

describe('an item clock', () => {
  it('counts each trigger from its date and disposes of the item alone at the earlier', async () => {
    const w = await world();
    const item = await expectAuditEvent(w.t, { action: 'privacy.clocked_item.tracked', subject: { kind: 'privacy_clocked_item', personId: w.ana } }, () =>
      openRequest(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, expiresOn: day('2026-10-01') }));
    expect(await clockedItemOf(w.t.ctx, { clock: firstOpened, item })).toEqual({ state: 'counting', item, dates: { expiresOn: '2026-10-01' }, dueOn: '2026-12-30' });

    // The sweep waits on the scheduler for the due day.
    const sweeps = await w.t.db.execute(sql`select "due_at" from "huvela"."due_work" where "organization_id" = ${w.t.organization.id} and "kind" = 'privacy.sweep'`);
    expect(sweeps.rows).toEqual([{ due_at: expect.anything() }]);
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();

    // The reader's relationship ends: thirty days from then comes first.
    const moved = await expectAuditEvent(w.t, { action: 'privacy.clocked_item.event_recorded' }, () =>
      recordItemEvent(w.t.ctx, { clock: firstOpened, item, event: 'relationshipEnded', on: day('2026-11-01') }));
    expect(moved).toMatchObject({ dates: { expiresOn: '2026-10-01', relationshipEnded: '2026-11-01' }, dueOn: '2026-12-01' });

    on(w, '2026-11-30');
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();
    on(w, '2026-12-01');
    const batch = (await expectAuditEvent(w.t, { action: 'privacy.disposal_batch.proposed' }, () => proposeDisposal(w.t.ctx, {})))!;
    expect(batch.items).toEqual([]);
    expect(batch.clockedItems).toEqual([{
      id: expect.any(String), clock: firstOpened.key, activity: readConfirmations.activity, item, legalEntityId: w.entity, personIds: [w.ana], dueOn: '2026-12-01', outcome: 'pending',
    }]);
    // An open batch lists it once.
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();

    await approveDisposal(w.t.ctx, { batchId: batch.id, reason: 'Revisão mensal' });
    disposed.length = 0;
    const executed = await expectAuditEvent(w.t, { action: 'privacy.clocked_item.disposed', subject: { kind: 'privacy_clocked_item' } }, () =>
      executeDisposal(w.t.ctx, { batchId: batch.id }));
    expect(executed).toMatchObject({ state: 'executed', clockedItems: [{ item, outcome: 'disposed' }] });
    expect(disposed).toEqual([{ item, legalEntityId: w.entity, personIds: [w.ana] }]);
    expect(await firstOpenedOf(w, item)).toBeNull();
    expect(await clockedItemOf(w.t.ctx, { clock: firstOpened, item })).toMatchObject({ state: 'disposed', dueOn: null });
    expect((await failure(trackItem(w.t.ctx, { clock: firstOpened, item, fields: { expiresOn: day('2027-01-01') } }))).i18nKey).toBe('huvela.privacy.errors.item_clock_ended');
  });

  it('is never due while no trigger has a date, and moves when a date is cleared', async () => {
    const w = await world();
    const item = { kind: requestKind, id: newId() };
    const command = defineCommand('fixture.trackBare', async (ctx, input: { fields: Record<string, LocalDate | null> }) => {
      const tracked = await trackItem(ctx, { clock: firstOpened, item, legalEntityId: w.entity, personIds: [w.bruno], fields: input.fields });
      await recordTestAuditEvent(ctx);
      return tracked;
    });
    expect(await command(w.t.ctx, { fields: {} })).toMatchObject({ state: 'counting', dates: {}, dueOn: null });
    expect(await command(w.t.ctx, { fields: { expiresOn: day('2026-01-01') } })).toMatchObject({ dueOn: '2026-04-01' });
    expect(await command(w.t.ctx, { fields: { expiresOn: null } })).toMatchObject({ dates: {}, dueOn: null });
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();
  });

  it('stops when its owner removed the item by another path', async () => {
    const w = await world();
    const kept = await openRequest(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, expiresOn: day('2026-01-01') });
    const erased = await openRequest(w.t.ctx, { personId: w.bruno, legalEntityId: w.entity, expiresOn: day('2026-01-01') });
    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    expect(batch.clockedItems.map(entry => entry.item.id).sort()).toEqual([kept.id, erased.id].sort());

    const stopped = await expectAuditEvent(w.t, { action: 'privacy.clocked_item.stopped' }, () => stopItemClock(w.t.ctx, { clock: firstOpened, item: erased }));
    expect(stopped).toMatchObject({ state: 'stopped', dueOn: null });
    await approveDisposal(w.t.ctx, { batchId: batch.id });
    disposed.length = 0;
    const executed = await executeDisposal(w.t.ctx, { batchId: batch.id });
    expect(Object.fromEntries(executed.clockedItems.map(entry => [entry.item.id, entry.outcome]))).toEqual({ [kept.id]: 'disposed', [erased.id]: 'deferred' });
    expect(disposed.map(entry => entry.item.id)).toEqual([kept.id]);
    expect(await firstOpenedOf(w, erased)).toBe('2026-09-02');
  });
});

describe('a Legal Hold', () => {
  it('keeps a held item out of a proposal, and stops its execution when placed after the proposal', async () => {
    const w = await world();
    const anas = await openRequest(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, expiresOn: day('2026-01-01') });
    const brunos = await openRequest(w.t.ctx, { personId: w.bruno, legalEntityId: w.entity, expiresOn: day('2026-01-01') });

    const onAna = await placeHold(w.t.ctx, { scope: { personId: w.ana }, reason: 'Reclamação trabalhista 0001234-56.2026' });
    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    expect(batch.clockedItems).toEqual([expect.objectContaining({ item: brunos })]);

    // A hold on the item itself, placed after the proposal, is re-checked at execution.
    const onItem = await placeHold(w.t.ctx, { scope: { activity: readConfirmations.activity, instance: brunos }, reason: 'Auditoria interna da comunicação' });
    await approveDisposal(w.t.ctx, { batchId: batch.id });
    disposed.length = 0;
    const executed = await executeDisposal(w.t.ctx, { batchId: batch.id });
    expect(executed.clockedItems).toEqual([expect.objectContaining({ item: brunos, outcome: 'held' })]);
    expect(disposed).toEqual([]);
    expect(await clockedItemOf(w.t.ctx, { clock: firstOpened, item: brunos })).toMatchObject({ state: 'counting' });

    // Lifted, both are proposed again.
    await liftHold(w.t.ctx, { id: onAna.id, reason: 'Acordo homologado' });
    await liftHold(w.t.ctx, { id: onItem.id, reason: 'Auditoria concluída' });
    const next = (await proposeDisposal(w.t.ctx, {}))!;
    expect(next.clockedItems.map(entry => entry.item.id).sort()).toEqual([anas.id, brunos.id].sort());
  });

  it('on another Legal Entity leaves the item alone', async () => {
    const w = await world();
    companies += 1;
    const other = await createLegalEntity(w.t.ctx, {
      country: 'PT', taxId: String(530000000 + companies), legalName: `Gama Logística ${companies}, Lda.`, currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
    });
    const item = await openRequest(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, expiresOn: day('2026-01-01') });
    await placeHold(w.t.ctx, { scope: { legalEntityId: other.id }, reason: 'Fiscalização na outra empresa' });
    expect((await proposeDisposal(w.t.ctx, {}))!.clockedItems).toEqual([expect.objectContaining({ item })]);
  });

  it('on the surviving Person of a merge covers the merged-away Person\'s items', async () => {
    const w = await world();
    const item = await openRequest(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, expiresOn: day('2026-01-01') });
    const privacy = mergeRepoints().find(entry => entry.module === 'privacy')!;
    const merge = defineCommand('fixture.mergePersons', async (ctx, input: { from: Id; to: Id }) => {
      await privacy.repoint(ctx, input);
      await recordTestAuditEvent(ctx);
    });
    await merge(w.t.ctx, { from: w.ana, to: w.bruno });
    await placeHold(w.t.ctx, { scope: { personId: w.bruno }, reason: 'Reclamação trabalhista 0007654-32.2026' });
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();
    expect(await clockedItemOf(w.t.ctx, { clock: firstOpened, item })).toMatchObject({ state: 'counting' });
  });
});

describe('the owner\'s calls', () => {
  it('refuse an unknown trigger, an untracked item, another item kind and an unregistered clock', async () => {
    const w = await world();
    const item = await openRequest(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, expiresOn: day('2026-10-01') });
    expect(await failure(trackItem(w.t.ctx, { clock: firstOpened, item, fields: { relationshipEnded: day('2026-10-01') } })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.unknown_trigger' });
    expect(await failure(recordItemEvent(w.t.ctx, { clock: firstOpened, item, event: 'expiresOn', on: day('2026-10-01') })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.unknown_trigger' });
    expect(await failure(recordItemEvent(w.t.ctx, { clock: firstOpened, item: { kind: requestKind, id: newId() }, event: 'relationshipEnded', on: day('2026-10-01') })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.privacy.errors.item_not_tracked' });
    expect(await failure(trackItem(w.t.ctx, { clock: firstOpened, item: { kind: postKind, id: item.id } })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.wrong_item_kind' });
    const stray = defineItemClock({ ...firstOpened, key: 'fixture-intranet.unregistered' });
    expect(await failure(trackItem(w.t.ctx, { clock: stray, item })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.unknown_item_clock' });
  });

  it('refuse a malformed clock at definition', () => {
    expect(() => defineItemClock({ ...firstOpened, key: 'fixture-intranet.firstOpened' })).toThrow(TypeError);
    expect(() => defineItemClock({ ...firstOpened, triggers: [] })).toThrow(/no trigger/);
    expect(() => registerItemClock({ ...firstOpened, activity: 'fixture-intranet.other' })).toThrow(/registered twice/);
  });

  it('keep each Organization\'s items to itself', async () => {
    const w = await world();
    await openRequest(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, expiresOn: day('2026-01-01') });
    const other = await w.t.otherOrganization({ permissions: ALL });
    expect(await proposeDisposal(other.ctx, {})).toBeNull();
    expect((await proposeDisposal(w.t.ctx, {}))!.clockedItems).toHaveLength(1);
  });
});
