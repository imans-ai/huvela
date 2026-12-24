/**
 * Record instances, default periods and their confirmation (ADR 0072), through the privacy kernel's
 * entry point. A fake recruiting module keeps one selection record per Candidacy; the `generic`
 * pack, which ships no retention minima, is given a test dataset with a rule that has a minimum of
 * zero and a default period of 24 months (as recruiting's selection record will) and a rule with a
 * minimum of 12 months and no default.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { classified, idColumn, tenantTable } from '../../../server/db/schema/columns';
import { registerDataset } from '../../../server/kernel/country';
import { contentHash, defineStatutoryDataset } from '../../../server/kernel/country/ports';
import { HuvelaError } from '../../../server/kernel/errors';
import { type OperationContext, defineCommand } from '../../../server/kernel/http';
import { type Id, type SubjectRef, defineSubjectKind, newId, subjectKinds } from '../../../server/kernel/ids';
import {
  type Declaration, activeOnly, admitRead, approveDisposal, confirmRetention, endPurpose, executeDisposal, exportFor, liftHold, listHolds, placeHold, processingRegistry,
  proposeDisposal, registerProcessingDeclarations, resumePurpose, retentionPeriodOf, retentionStateOf, setProcessingOverlay,
} from '../../../server/kernel/privacy';
import { RETENTION_MINIMA_DATASET, type RetentionMinimaContent } from '../../../server/kernel/privacy/ports';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { generic } from '../../../server/packs/generic';
import { type TestContext, createFixtureTables, createTestContext, expectAuditEvent, recordTestAuditEvent } from '../../support';

const day = LocalDate.parse;
// Use the fictional retention rules below in place of the generic pack's shipped dataset.
vi.mock('../../../server/packs/generic/privacy', () => ({ genericPrivacyDatasets: [] }));
const ALL: readonly PermissionCode[] = ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve', 'huvela.holds.manage', 'huvela.restricted.view'];

const candidacyKind = defineSubjectKind('fixture_candidacy');

// ---------------------------------------------------------------------------------------------
// A fake recruiting module and a test dataset for the `generic` pack

const fixtureCandidacyNote = tenantTable('fixture_candidacy_note', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  candidacyId: idColumn('candidacy_id').notNull(),
  body: classified(text('body').notNull(), 'personal_identity'),
});

const erased: { personId: Id; legalEntityId: Id; instance: SubjectRef | undefined }[] = [];

const selection: Declaration = {
  activity: 'fixture-recruiting.selection',
  purposeKey: 'huvela.fixture.selection',
  dataClasses: ['personal_identity'],
  tables: [fixtureCandidacyNote],
  legalBasis: 'contract',
  retention: 'fixture.selection',
  export: (ctx, personId) => ctx.tx.select({ candidacyId: fixtureCandidacyNote.candidacyId, body: fixtureCandidacyNote.body }).from(fixtureCandidacyNote)
    .where(and(eq(fixtureCandidacyNote.organizationId, ctx.organization.id), eq(fixtureCandidacyNote.personId, personId))),
  erase: async (ctx, personId, scope) => {
    erased.push({ personId, legalEntityId: scope.legalEntityId, instance: scope.instance });
    if (!scope.instance) return;
    await ctx.tx.delete(fixtureCandidacyNote).where(and(
      eq(fixtureCandidacyNote.organizationId, ctx.organization.id),
      eq(fixtureCandidacyNote.personId, personId),
      eq(fixtureCandidacyNote.candidacyId, scope.instance.id),
    ));
  },
};

const plain: Declaration = {
  activity: 'fixture-recruiting.plain',
  purposeKey: 'huvela.fixture.plain',
  dataClasses: ['personal_identity'],
  tables: [fixtureCandidacyNote],
  legalBasis: 'contract',
  retention: 'fixture.plain',
};

const unlisted: Declaration = { ...plain, activity: 'fixture-recruiting.unlisted', retention: 'fixture.unlisted' };

const minima: RetentionMinimaContent = {
  'fixture.selection': { months: 0, defaultMonths: 24, countedFrom: 'the close of the Candidacy', source: 'Fictional policy for the test', awaitingValidation: false, note: null },
  'fixture.plain': { months: 12, countedFrom: 'the end of the purpose', source: 'Fictional rule for the test', awaitingValidation: false, note: null },
};

const minimaDataset = defineStatutoryDataset<RetentionMinimaContent>(generic, {
  key: RETENTION_MINIMA_DATASET,
  labelKey: 'huvela.fixture.minima',
  versions: [{
    version: '2000.1', validFrom: '2000-01-01', validTo: null, publishedAt: '1999-12-01', coverageUntil: '2099-12-31',
    sources: [{ title: 'Fictional table for the test' }], hash: contentHash(minima), content: minima,
  }],
});

const undo: (() => void)[] = [];

beforeAll(async () => {
  await createFixtureTables({ fixtureCandidacyNote });
  subjectKinds.register(candidacyKind, 'fixture-recruiting');
  undo.push(registerDataset(minimaDataset));
  undo.push(registerProcessingDeclarations([selection, plain, unlisted].map(declaration => ({ module: 'fixture-recruiting', declaration }))));
});

afterAll(() => {
  for (const step of undo.reverse()) step();
});

const writeNote = defineCommand('fixture.writeCandidacyNote', async (ctx, input: { personId: Id; legalEntityId: Id; candidacyId: Id; body: string }) => {
  await ctx.tx.insert(fixtureCandidacyNote).values({ organizationId: ctx.organization.id, ...input });
  await recordTestAuditEvent(ctx);
});

// ---------------------------------------------------------------------------------------------
// Arrangement

interface World {
  readonly t: TestContext;
  /** Served by the `generic` pack, with the test dataset. */
  readonly entity: Id;
  readonly ana: Id;
  /** Two Candidacies of Ana's at the same Legal Entity. */
  readonly first: SubjectRef;
  readonly second: SubjectRef;
}

let companies = 0;

async function world(options: { permissions?: readonly PermissionCode[] } = {}): Promise<World> {
  const t = await createTestContext({ permissions: options.permissions ?? ALL });
  companies += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: String(520000000 + companies), legalName: `Beta Recrutamento ${companies}, Lda.`, currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  const ana = t.people.addPerson({ name: 'Ana Ferraz' });
  const first = { kind: candidacyKind, id: newId() };
  const second = { kind: candidacyKind, id: newId() };
  return { t, entity: entity.id, ana, first, second };
}

const ref = (w: World, instance?: SubjectRef) => ({ activity: selection.activity, legalEntityId: w.entity, personId: w.ana, ...(instance ? { instance } : {}) });

async function failure(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

async function notesOf(w: World): Promise<Id[]> {
  const rows = await w.t.db.select({ candidacyId: fixtureCandidacyNote.candidacyId }).from(fixtureCandidacyNote)
    .where(and(eq(fixtureCandidacyNote.organizationId, w.t.organization.id), inArray(fixtureCandidacyNote.candidacyId, [w.first.id, w.second.id])));
  return rows.map(row => row.candidacyId).sort();
}

async function withNotes(w: World): Promise<void> {
  await writeNote(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, candidacyId: w.first.id, body: 'Entrevista com a equipa de logística' });
  await writeNote(w.t.ctx, { personId: w.ana, legalEntityId: w.entity, candidacyId: w.second.id, body: 'Candidatura à vaga de analista' });
}

// ---------------------------------------------------------------------------------------------

describe('record instances', () => {
  it('end and resume each instance of one activity for one Person on its own', async () => {
    const w = await world();
    await withNotes(w);
    const closed = await expectAuditEvent(w.t, { action: 'privacy.retention.restricted', subject: { kind: 'retention_state', personId: w.ana } }, () =>
      endPurpose(w.t.ctx, { ...ref(w, w.first), anchor: day('2026-03-31') }));
    expect(closed).toMatchObject({ state: 'retained_restricted', anchor: '2026-03-31', dueOn: '2028-03-31' });
    expect(await retentionStateOf(w.t.ctx, ref(w, w.second))).toMatchObject({ state: 'active' });
    expect(await retentionStateOf(w.t.ctx, ref(w))).toMatchObject({ state: 'active' });

    const visible = async () => (await w.t.db.transaction(tx => tx.select({ candidacyId: fixtureCandidacyNote.candidacyId }).from(fixtureCandidacyNote)
      .where(and(
        eq(fixtureCandidacyNote.organizationId, w.t.organization.id),
        activeOnly({ ...w.t.ctx, tx, operation: 'fixture.search' } as OperationContext, {
          activity: selection.activity,
          person: fixtureCandidacyNote.personId,
          legalEntity: fixtureCandidacyNote.legalEntityId,
          instance: { kind: candidacyKind, id: fixtureCandidacyNote.candidacyId },
        }),
      )))).map(row => row.candidacyId);
    expect(await visible()).toEqual([w.second.id]);
    expect(await admitRead(w.t.ctx, { ...ref(w, w.second), dataClasses: ['personal_identity'] })).toEqual({ state: 'active' });
    expect(await failure(admitRead(w.t.ctx, { ...ref(w, w.first), dataClasses: ['personal_identity'] })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.reason_required' });

    // A new Candidacy closing does not revive the first; resuming the first leaves the second restricted.
    await endPurpose(w.t.ctx, { ...ref(w, w.second), anchor: day('2026-06-30') });
    expect(await visible()).toEqual([]);
    await expectAuditEvent(w.t, { action: 'privacy.retention.resumed' }, () => resumePurpose(w.t.ctx, ref(w, w.first)));
    expect(await retentionStateOf(w.t.ctx, ref(w, w.first))).toMatchObject({ state: 'active' });
    expect(await retentionStateOf(w.t.ctx, ref(w, w.second))).toMatchObject({ state: 'retained_restricted', dueOn: '2028-06-30' });
    expect(await visible()).toEqual([w.first.id]);

    // The export lists each instance's retention.
    const exported = await exportFor(w.t.ctx, { personId: w.ana, reason: 'Pedido de acesso 2026-07' });
    expect(exported.retention).toEqual([expect.objectContaining({ activity: selection.activity, instance: w.second, state: 'retained_restricted' })]);
  });

  it('keeps a record without instance apart from the instances', async () => {
    const w = await world();
    await endPurpose(w.t.ctx, { ...ref(w), anchor: day('2026-01-31') });
    expect(await retentionStateOf(w.t.ctx, ref(w, w.first))).toMatchObject({ state: 'active' });
    await endPurpose(w.t.ctx, { ...ref(w, w.first), anchor: day('2026-02-28') });
    expect(await retentionStateOf(w.t.ctx, ref(w))).toMatchObject({ anchor: '2026-01-31' });
    expect(await retentionStateOf(w.t.ctx, ref(w, w.first))).toMatchObject({ anchor: '2026-02-28' });
  });

  it('refuses an instance kind no module registered', async () => {
    const w = await world();
    const unknown = { kind: defineSubjectKind('fixture_unregistered'), id: newId() };
    expect(await failure(endPurpose(w.t.ctx, { ...ref(w, unknown), anchor: day('2026-01-31') })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.unknown_instance_kind' });
    expect(await failure(placeHold(w.t.ctx, { scope: { instance: unknown }, reason: 'Reclamação' })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.unknown_instance_kind' });
  });

  it('holds one instance, and proposes and disposes of the others one by one', async () => {
    const w = await world();
    await withNotes(w);
    await endPurpose(w.t.ctx, { ...ref(w, w.first), anchor: day('2022-01-31') });
    await endPurpose(w.t.ctx, { ...ref(w, w.second), anchor: day('2022-03-31') });
    const hold = await expectAuditEvent(w.t, { action: 'privacy.legal_hold.placed' }, () =>
      placeHold(w.t.ctx, { scope: { activity: selection.activity, instance: w.first }, reason: 'Reclamação sobre o processo de seleção' }));
    expect(await listHolds(w.t.ctx, {})).toEqual([expect.objectContaining({ id: hold.id, instance: w.first, personId: null })]);

    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    expect(batch.items).toEqual([expect.objectContaining({ personId: w.ana, instance: w.second, dueOn: '2024-03-31', outcome: 'pending' })]);
    await approveDisposal(w.t.ctx, { batchId: batch.id });
    erased.length = 0;
    const executed = await executeDisposal(w.t.ctx, { batchId: batch.id });
    expect(executed.items).toEqual([expect.objectContaining({ instance: w.second, outcome: 'disposed' })]);
    expect(erased).toEqual([{ personId: w.ana, legalEntityId: w.entity, instance: w.second }]);
    expect(await notesOf(w)).toEqual([w.first.id]);
    expect(await retentionStateOf(w.t.ctx, ref(w, w.second))).toMatchObject({ state: 'disposed' });
    expect(await retentionStateOf(w.t.ctx, ref(w, w.first))).toMatchObject({ state: 'retained_restricted' });

    // Lifted, the held instance is proposed in a batch of its own.
    await liftHold(w.t.ctx, { id: hold.id, reason: 'Reclamação arquivada' });
    const next = (await proposeDisposal(w.t.ctx, {}))!;
    expect(next.items).toEqual([expect.objectContaining({ instance: w.first })]);
  });
});

describe('the pack\'s default period', () => {
  it('sets the due date without an Organization period, and gives way to one at or above the minimum', async () => {
    const w = await world();
    expect(await endPurpose(w.t.ctx, { ...ref(w, w.first), anchor: day('2026-01-31') })).toMatchObject({ dueOn: '2028-01-31' });
    expect(await retentionPeriodOf(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity })).toMatchObject({
      minimumMonths: 0, defaultMonths: 24, organizationMonths: null, months: 24, awaitingValidation: false, awaitingConfirmation: true, confirmation: null,
    });

    // The Organization may lower the default to anything at or above the minimum.
    await setProcessingOverlay(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity, from: day('2026-01-01'), retentionMonths: 6 });
    expect(await endPurpose(w.t.ctx, { ...ref(w, w.second), anchor: day('2026-01-31') })).toMatchObject({ dueOn: '2026-07-31' });
    expect(await retentionPeriodOf(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity })).toMatchObject({ organizationMonths: 6, months: 6 });
  });

  it('counts the minimum alone for a rule without a default, and refuses a period below it', async () => {
    const w = await world();
    expect(await endPurpose(w.t.ctx, { activity: plain.activity, legalEntityId: w.entity, personId: w.ana, anchor: day('2026-01-31') }))
      .toEqual({ state: 'retained_restricted', anchor: '2026-01-31', dueOn: '2027-01-31', awaitingValidation: false });
    expect(await failure(setProcessingOverlay(w.t.ctx, { legalEntityId: w.entity, activity: plain.activity, from: day('2026-01-01'), retentionMonths: 11 })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.below_minimum', params: { minimum: '12' } });
    expect(await retentionPeriodOf(w.t.ctx, { legalEntityId: w.entity, activity: plain.activity }))
      .toMatchObject({ minimumMonths: 12, defaultMonths: null, months: 12, awaitingConfirmation: false });
  });
});

describe('confirming the periods', () => {
  it('records who confirmed the period in force, and clears the validation flag of later proposals', async () => {
    const w = await world();
    await endPurpose(w.t.ctx, { ...ref(w, w.first), anchor: day('2022-01-31') });
    const unconfirmed = (await proposeDisposal(w.t.ctx, {}))!;
    expect(unconfirmed).toMatchObject({ awaitingValidation: true, items: [{ instance: w.first, awaitingValidation: true }] });

    const confirmed = await expectAuditEvent(w.t, { action: 'privacy.retention.confirmed', subject: { kind: 'retention_confirmation' } }, () =>
      confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity }, { expectedVersion: 0 }));
    expect(confirmed).toMatchObject({ months: 24, awaitingConfirmation: false, confirmation: { months: 24, confirmedBy: w.t.session.user.id, current: true, version: 1 } });
    expect((await failure(confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity }, { expectedVersion: 0 }))).code).toBe('version_conflict');

    await endPurpose(w.t.ctx, { ...ref(w, w.second), anchor: day('2022-01-31') });
    const next = (await proposeDisposal(w.t.ctx, {}))!;
    expect(next).toMatchObject({ awaitingValidation: false, items: [{ instance: w.second, awaitingValidation: false }] });

    const registry = await processingRegistry(w.t.ctx, {});
    const entity = registry.activities.find(item => item.activity === selection.activity)!.legalEntities.find(item => item.legalEntityId === w.entity)!;
    expect(entity.legalMinimum).toMatchObject({ months: 0, defaultMonths: 24 });
    expect(entity.period).toMatchObject({ months: 24, awaitingConfirmation: false, confirmation: { current: true } });
  });

  it('asks again once the period in force changed', async () => {
    const w = await world();
    await confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity });
    await setProcessingOverlay(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity, from: day('2026-01-01'), retentionMonths: 36 });
    expect(await retentionPeriodOf(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity }))
      .toMatchObject({ months: 36, awaitingConfirmation: true, confirmation: { months: 24, current: false } });
    expect(await endPurpose(w.t.ctx, { ...ref(w, w.first), anchor: day('2026-01-31') })).toMatchObject({ dueOn: '2029-01-31', awaitingValidation: true });
    const again = await confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity }, { expectedVersion: 1 });
    expect(again).toMatchObject({ awaitingConfirmation: false, confirmation: { months: 36, current: true, version: 2 } });
  });

  it('needs the manage Permission, and a period to confirm', async () => {
    const w = await world({ permissions: ['huvela.privacy.view'] });
    expect((await failure(confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity }))).code).toBe('no_permission');
    expect(await retentionPeriodOf(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity })).toMatchObject({ awaitingConfirmation: true });
    w.t.session.grant('huvela.privacy.manage');
    expect(await failure(confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: unlisted.activity })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.privacy.errors.nothing_to_confirm' });
    expect(await failure(confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: 'nobody.nothing' })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.unknown_activity' });
    const stranger = await w.t.asUser({ id: 'user-stranger' }, { permissions: [] });
    expect((await failure(retentionPeriodOf(stranger.ctx, { legalEntityId: w.entity, activity: selection.activity }))).code).toBe('no_permission');
  });

  it('keeps confirmations to their Organization', async () => {
    const w = await world();
    await confirmRetention(w.t.ctx, { legalEntityId: w.entity, activity: selection.activity });
    const other = await w.t.otherOrganization({ permissions: ALL });
    expect((await failure(retentionPeriodOf(other.ctx, { legalEntityId: w.entity, activity: selection.activity }))).code).toBe('not_found');
    const stored = await w.t.db.execute(sql`select count(*)::int as n from "huvela"."retention_confirmation" where "organization_id" = ${w.t.organization.id}`);
    expect(stored.rows).toEqual([{ n: 1 }]);
  });
});
