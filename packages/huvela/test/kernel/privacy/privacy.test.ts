/**
 * The privacy kernel through its entry point (ADR 0011), with two fake module declarations: a
 * payroll module whose payslips are Evidence (an immutable, chained table) and a notes module whose
 * notes only their subject may read (self-only). Both are registered as the composition root would.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq, sql } from 'drizzle-orm';
import { integer, text } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { classified, idColumn, tenantTable } from '../../../server/db/schema/columns';
import { appendEvidence, verifyEvidenceChain } from '../../../server/kernel/audit';
import { accessLog } from '../../../server/kernel/audit/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import { type OperationContext, defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { mergeRepoints } from '../../../server/kernel/people-port';
import {
  type Declaration, activeOnly, admitRead, approveDisposal, disposalBatchOf, endPurpose, executeDisposal, exportFor, liftHold, listDisposalBatches,
  listHolds, placeHold, processingRegistry, proposeDisposal, registerProcessingDeclarations, resumePurpose, retentionStateOf, setProcessingOverlay,
} from '../../../server/kernel/privacy';
import { runDue } from '../../../server/kernel/scheduler';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, auditEventsOf, createFixtureTables, createTestContext, expectAuditEvent, recordTestAuditEvent } from '../../support';

const day = LocalDate.parse;
const ROOT = fictionalCnpjRoot('privacy-test:alpha');
const ALL: readonly PermissionCode[] = ['huvela.privacy.view', 'huvela.privacy.manage', 'huvela.disposal.approve', 'huvela.holds.manage', 'huvela.restricted.view'];

// ---------------------------------------------------------------------------------------------
// Two fake modules

const fixturePayslip = tenantTable('fixture_payslip', {
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  month: text('month').notNull(),
  netCents: classified(integer('net_cents').notNull(), 'payroll_financial'),
});

const fixtureSelfNote = tenantTable('fixture_self_note', {
  personId: idColumn('person_id').notNull(),
  body: classified(text('body').notNull(), 'personal_identity'),
});

const erased: { activity: string; personId: Id; legalEntityId: Id }[] = [];

const payslips: Declaration = {
  activity: 'fixture-payroll.payslips',
  purposeKey: 'huvela.fixture.payslips',
  dataClasses: ['payroll_financial'],
  tables: [fixturePayslip],
  legalBasis: 'legal_obligation',
  // `br`: 60 months from the end of the relationship.
  retention: 'labour.records',
  export: (ctx, personId) => ctx.tx.select({ month: fixturePayslip.month, netCents: fixturePayslip.netCents }).from(fixturePayslip)
    .where(and(eq(fixturePayslip.organizationId, ctx.organization.id), eq(fixturePayslip.personId, personId))),
  erase: async (ctx, personId, scope) => {
    erased.push({ activity: 'fixture-payroll.payslips', personId, legalEntityId: scope.legalEntityId });
    await ctx.tx.delete(fixturePayslip).where(and(
      eq(fixturePayslip.organizationId, ctx.organization.id),
      eq(fixturePayslip.personId, personId),
      eq(fixturePayslip.legalEntityId, scope.legalEntityId),
    ));
  },
};

const selfNotes: Declaration = {
  activity: 'fixture-notes.self_notes',
  purposeKey: 'huvela.fixture.self_notes',
  dataClasses: ['personal_identity'],
  tables: [fixtureSelfNote],
  legalBasis: 'consent',
  // `br`: 120 months.
  retention: 'social_security.records',
  export: (ctx, personId) => ctx.tx.select({ body: fixtureSelfNote.body }).from(fixtureSelfNote)
    .where(and(eq(fixtureSelfNote.organizationId, ctx.organization.id), eq(fixtureSelfNote.personId, personId))),
  erase: async (ctx, personId, scope) => {
    erased.push({ activity: 'fixture-notes.self_notes', personId, legalEntityId: scope.legalEntityId });
    await ctx.tx.delete(fixtureSelfNote).where(and(eq(fixtureSelfNote.organizationId, ctx.organization.id), eq(fixtureSelfNote.personId, personId)));
  },
};

let unregister: () => void = () => undefined;

beforeAll(async () => {
  await createFixtureTables({ fixturePayslip, fixtureSelfNote });
  const t = await createTestContext();
  await t.db.execute(sql.raw(`SELECT "huvela"."make_immutable"('"huvela"."fixture_payslip"')`));
  unregister = registerProcessingDeclarations([{ module: 'fixture-payroll', declaration: payslips }, { module: 'fixture-notes', declaration: selfNotes }]);
});

afterAll(() => unregister());

/** A payslip is Evidence: written once, chained by its hash. */
const issuePayslip = defineCommand('fixture.issuePayslip', async (ctx, input: { personId: Id; legalEntityId: Id; month: string }) => {
  const id = newId();
  await ctx.tx.insert(fixturePayslip).values({ id, organizationId: ctx.organization.id, ...input, netCents: 312_000 });
  await appendEvidence(ctx, { source: 'fixture.payslip', id, contentHash: 'a'.repeat(64) });
  await recordTestAuditEvent(ctx);
  return id;
});

const writeNote = defineCommand('fixture.writeNote', async (ctx, input: { personId: Id; body: string }) => {
  await ctx.tx.insert(fixtureSelfNote).values({ organizationId: ctx.organization.id, ...input });
  await recordTestAuditEvent(ctx);
});

// ---------------------------------------------------------------------------------------------
// Arrangement

interface World {
  readonly t: TestContext;
  /** A Brazilian Legal Entity: the `br` pack's minima apply. */
  readonly brazil: Id;
  /** A Portuguese one: the `generic` pack lists no minimum, so records are retained. */
  readonly portugal: Id;
  readonly ana: Id;
  readonly bruno: Id;
}

let companies = 0;

async function world(options: { permissions?: readonly PermissionCode[]; clock?: ReturnType<typeof manualClock> } = {}): Promise<World> {
  const t = await createTestContext({ permissions: options.permissions ?? ALL, ...(options.clock ? { clock: options.clock } : {}) });
  companies += 1;
  const brazil = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, companies), legalName: `Alfa Privacidade ${companies} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const portugal = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: String(510000000 + companies), legalName: `Alfa Europa ${companies}, Lda.`, currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  const ana = t.people.addRelationship({ name: 'Ana Ferraz', legalEntityId: brazil.id, start: day('2015-02-01'), end: day('2020-01-10') }).personId;
  const bruno = t.people.addRelationship({ name: 'Bruno Lacerda', legalEntityId: brazil.id, start: day('2018-03-01') }).personId;
  return { t, brazil: brazil.id, portugal: portugal.id, ana, bruno };
}

/** The error a promise rejects with. */
async function failure(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

const payslipsOf = async (t: TestContext, personId: Id) =>
  t.db.select().from(fixturePayslip).where(and(eq(fixturePayslip.organizationId, t.organization.id), eq(fixturePayslip.personId, personId)));

/** Ana left in January 2020: her payslips are due on 2025-01-10, before today (2026-11-14). Bruno's purpose ended this year. */
async function retained(w: World): Promise<void> {
  await issuePayslip(w.t.ctx, { personId: w.ana, legalEntityId: w.brazil, month: '2019-12' });
  await issuePayslip(w.t.ctx, { personId: w.bruno, legalEntityId: w.brazil, month: '2026-09' });
  await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana, anchor: day('2020-01-10') });
  await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.bruno, anchor: day('2026-10-01') });
}

// ---------------------------------------------------------------------------------------------

describe('the Processing Registry', () => {
  it('shows every declaration with the legal minimum and article of each Legal Entity\'s pack', async () => {
    const w = await world();
    const registry = await processingRegistry(w.t.ctx, {});
    const entry = registry.activities.find(item => item.activity === payslips.activity)!;
    expect(entry).toMatchObject({ module: 'fixture-payroll', legalBasis: 'legal_obligation', retention: 'labour.records', exportable: true, erasable: true });
    const brazil = entry.legalEntities.find(item => item.legalEntityId === w.brazil)!;
    expect(brazil.legalMinimum).toMatchObject({ months: 60, awaitingValidation: true });
    expect(brazil.legalBasisArticle).toMatchObject({ article: 'LGPD, art. 7º, II', awaitingValidation: true });
    const portugal = entry.legalEntities.find(item => item.legalEntityId === w.portugal)!;
    expect(portugal).toMatchObject({ legalMinimum: null, legalBasisArticle: null, overlay: null });
  });

  it('records the overlay over time and refuses a retention period below the legal minimum', async () => {
    const w = await world();
    const error = await failure(setProcessingOverlay(w.t.ctx, { legalEntityId: w.brazil, activity: payslips.activity, from: day('2026-01-01'), retentionMonths: 59 }));
    expect(error).toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.below_minimum', params: { minimum: '60' } });

    const overlay = await expectAuditEvent(w.t, { action: 'privacy.overlay.changed' }, () => setProcessingOverlay(w.t.ctx, {
      legalEntityId: w.brazil,
      activity: payslips.activity,
      from: day('2026-01-01'),
      controller: 'Alfa Holding S.A.',
      privacyOfficer: 'dpo@alfa.example',
      recipients: ['Folha Externa Ltda.'],
      retentionMonths: 120,
    }, { expectedVersion: 0 }));
    expect(overlay).toMatchObject({ version: 1, current: { controller: 'Alfa Holding S.A.', recipients: ['Folha Externa Ltda.'], retentionMonths: 120, from: '2026-01-01' } });
    const conflict = await failure(setProcessingOverlay(w.t.ctx, { legalEntityId: w.brazil, activity: payslips.activity, from: day('2026-06-01') }, { expectedVersion: 0 }));
    expect(conflict.code).toBe('version_conflict');

    const registry = await processingRegistry(w.t.ctx, { on: day('2026-11-14') });
    const brazil = registry.activities.find(item => item.activity === payslips.activity)!.legalEntities.find(item => item.legalEntityId === w.brazil)!;
    expect(brazil.overlay).toMatchObject({ privacyOfficer: 'dpo@alfa.example', retentionMonths: 120 });
  });

  it('refuses an activity nobody declared, and asks for the Permissions', async () => {
    const w = await world();
    expect(await failure(setProcessingOverlay(w.t.ctx, { legalEntityId: w.brazil, activity: 'nobody.nothing', from: day('2026-01-01') })))
      .toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.unknown_activity' });
    const viewer = await world({ permissions: [] });
    expect((await failure(processingRegistry(viewer.t.ctx, {}))).code).toBe('no_permission');
    expect((await failure(setProcessingOverlay(viewer.t.ctx, { legalEntityId: viewer.brazil, activity: payslips.activity, from: day('2026-01-01') }))).code).toBe('no_permission');
  });
});

describe('export for a Person', () => {
  it('gathers what both modules hold across Legal Entities, a self-only note included, and logs the export with its reason', async () => {
    const w = await world();
    // Bruno works at the Brazilian company today; his purpose at the Portuguese one ended.
    await issuePayslip(w.t.ctx, { personId: w.bruno, legalEntityId: w.brazil, month: '2026-09' });
    await issuePayslip(w.t.ctx, { personId: w.bruno, legalEntityId: w.portugal, month: '2017-12' });
    await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.portugal, personId: w.bruno, anchor: day('2018-01-31') });
    await writeNote(w.t.ctx, { personId: w.bruno, body: 'Only Bruno may read this note' });
    await writeNote(w.t.ctx, { personId: w.ana, body: 'Ana\'s note' });

    const result = await exportFor(w.t.ctx, { personId: w.bruno, reason: 'Access request 2026-031' });
    const byActivity = Object.fromEntries(result.activities.map(item => [item.activity, item]));
    expect(byActivity[payslips.activity]).toMatchObject({ module: 'fixture-payroll' });
    expect(byActivity[payslips.activity]!.data).toEqual(expect.arrayContaining([{ month: '2026-09', netCents: 312_000 }, { month: '2017-12', netCents: 312_000 }]));
    expect(byActivity[selfNotes.activity]).toMatchObject({ module: 'fixture-notes', data: [{ body: 'Only Bruno may read this note' }] });
    expect(result.legalEntities.map(item => item.legalEntityId).sort()).toEqual([w.brazil, w.portugal].sort());
    expect(result.retention).toEqual([expect.objectContaining({ legalEntityId: w.portugal, state: 'retained_restricted', dueOn: null })]);

    const logged = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.access, 'export')));
    expect(logged.map(row => row.dataClass).sort()).toEqual(['payroll_financial', 'personal_identity']);
    expect(logged[0]).toMatchObject({ rule: 'privacy.data_subject_export', reason: 'Access request 2026-031', personIds: [w.bruno], subjectIds: [result.id] });
  });

  it('needs the manage Permission and a reason', async () => {
    const w = await world({ permissions: ['huvela.privacy.view'] });
    expect((await failure(exportFor(w.t.ctx, { personId: w.ana, reason: 'Request' }))).code).toBe('no_permission');
    w.t.session.grant('huvela.privacy.manage');
    expect(await failure(exportFor(w.t.ctx, { personId: w.ana, reason: ' ' }))).toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.privacy.errors.reason_required' });
  });
});

describe('retention states', () => {
  it('restricts a record from the day its purpose ended, due when the legal minimum has run', async () => {
    const w = await world();
    const state = await expectAuditEvent(w.t, { action: 'privacy.retention.restricted', subject: { kind: 'retention_state', personId: w.ana } }, () =>
      endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana, anchor: day('2020-01-10') }));
    expect(state).toEqual({ state: 'retained_restricted', anchor: '2020-01-10', dueOn: '2025-01-10', awaitingValidation: true });
    expect(await retentionStateOf(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.bruno })).toMatchObject({ state: 'active' });

    // Under the generic pack nothing is due: a missing minimum means retain.
    expect(await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.portugal, personId: w.ana, anchor: day('2020-01-10') }))
      .toMatchObject({ state: 'retained_restricted', dueOn: null });
  });

  it('keeps restricted records out of the owner\'s queries', async () => {
    const w = await world();
    await issuePayslip(w.t.ctx, { personId: w.ana, legalEntityId: w.brazil, month: '2019-12' });
    await issuePayslip(w.t.ctx, { personId: w.bruno, legalEntityId: w.brazil, month: '2026-09' });
    await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana, anchor: day('2020-01-10') });
    const visible = async () => (await w.t.db.transaction(tx => tx.select({ personId: fixturePayslip.personId }).from(fixturePayslip)
      .where(and(
        eq(fixturePayslip.organizationId, w.t.organization.id),
        activeOnly({ ...w.t.ctx, tx, operation: 'fixture.search' } as OperationContext, { activity: payslips.activity, person: fixturePayslip.personId, legalEntity: fixturePayslip.legalEntityId }),
      )))).map(row => row.personId);
    expect(await visible()).toEqual([w.bruno]);

    await resumePurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana });
    expect((await visible()).sort()).toEqual([w.ana, w.bruno].sort());
  });

  /** Access cases as data for the restricted state, run by one loop. */
  const RESTRICTED_CASES: readonly {
    readonly name: string;
    readonly state: 'active' | 'restricted' | 'disposed';
    readonly permissions: readonly PermissionCode[];
    readonly reason: string | null;
    readonly expect: 'active' | 'admitted' | 'no_permission' | 'invalid_input' | 'not_found';
  }[] = [
    { name: 'an active record needs neither Permission nor reason', state: 'active', permissions: [], reason: null, expect: 'active' },
    { name: 'a restricted record without the Permission is refused', state: 'restricted', permissions: [], reason: 'Labour claim', expect: 'no_permission' },
    { name: 'a restricted record without a reason is refused', state: 'restricted', permissions: ['huvela.restricted.view'], reason: null, expect: 'invalid_input' },
    { name: 'a restricted record is read with the Permission and a logged reason', state: 'restricted', permissions: ['huvela.restricted.view'], reason: 'Labour claim 0001234', expect: 'admitted' },
    { name: 'a disposed record is not found', state: 'disposed', permissions: ['huvela.restricted.view'], reason: 'Audit', expect: 'not_found' },
  ];

  it.each(RESTRICTED_CASES)('$name', async (testCase) => {
    const w = await world();
    if (testCase.state !== 'active') await retained(w);
    if (testCase.state === 'disposed') {
      const batch = (await proposeDisposal(w.t.ctx, {}))!;
      await approveDisposal(w.t.ctx, { batchId: batch.id });
      await executeDisposal(w.t.ctx, { batchId: batch.id });
    }
    const reader = await w.t.asUser({ id: 'user-reader' }, { permissions: [...testCase.permissions] });
    const read = admitRead(reader.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana, dataClasses: ['payroll_financial'], reason: testCase.reason });
    if (testCase.expect === 'active' || testCase.expect === 'admitted') {
      expect(await read).toEqual({ state: testCase.expect === 'active' ? 'active' : 'retained_restricted' });
      const logged = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.rule, 'privacy.restricted')));
      expect(logged.map(row => row.reason)).toEqual(testCase.expect === 'admitted' ? [testCase.reason] : []);
    }
    else {
      expect((await failure(read)).code).toBe(testCase.expect);
    }
  });

  it('never shows another Organization\'s restricted record', async () => {
    const w = await world();
    await retained(w);
    const other = await w.t.otherOrganization({ permissions: ALL });
    expect(await admitRead(other.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana, dataClasses: ['payroll_financial'] })).toEqual({ state: 'active' });
    expect(await listDisposalBatches(other.ctx, {})).toEqual([]);
  });
});

describe('disposal', () => {
  it('proposes the due records that no hold covers', async () => {
    const w = await world();
    await retained(w);
    await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.portugal, personId: w.ana, anchor: day('2010-01-01') });
    const batch = await expectAuditEvent(w.t, { action: 'privacy.disposal_batch.proposed' }, () => proposeDisposal(w.t.ctx, {}));
    expect(batch).toMatchObject({ state: 'proposed', awaitingValidation: true, items: [{ personId: w.ana, legalEntityId: w.brazil, dueOn: '2025-01-10', outcome: 'pending' }] });
    // Listed once: a second proposal finds nothing new.
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();
  });

  it('leaves out a held record, and a record whose period the Organization extended', async () => {
    const w = await world();
    await retained(w);
    const hold = await expectAuditEvent(w.t, { action: 'privacy.legal_hold.placed', reason: 'Labour claim 0001234' }, () =>
      placeHold(w.t.ctx, { scope: { personId: w.ana }, reason: 'Labour claim 0001234' }));
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();
    await liftHold(w.t.ctx, { id: hold.id, reason: 'Claim settled' }, { expectedVersion: hold.version });
    await setProcessingOverlay(w.t.ctx, { legalEntityId: w.brazil, activity: payslips.activity, from: day('2026-01-01'), retentionMonths: 120 });
    expect(await proposeDisposal(w.t.ctx, {})).toBeNull();
    expect(await retentionStateOf(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana })).toMatchObject({ dueOn: '2030-01-10' });
  });

  it('refuses approval without the disposal Permission', async () => {
    const w = await world();
    await retained(w);
    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    const officer = await w.t.asUser({ id: 'user-officer' }, { permissions: ['huvela.privacy.view', 'huvela.privacy.manage'] });
    expect(await failure(approveDisposal(officer.ctx, { batchId: batch.id }))).toMatchObject({ code: 'no_permission', params: { permission: 'huvela.disposal.approve' } });
    expect((await failure(executeDisposal(officer.ctx, { batchId: batch.id }))).code).toBe('no_permission');
    expect((await failure(approveDisposal(w.t.ctx, { batchId: batch.id }, { expectedVersion: batch.version + 1 }))).code).toBe('version_conflict');
  });

  it('executes an approved batch: erase handlers run, evidence rows go whole, holds are re-checked and the chain stays verifiable', async () => {
    const w = await world();
    await retained(w);
    const carla = w.t.people.addRelationship({ name: 'Carla Nunes', legalEntityId: w.brazil, start: day('2012-01-01'), end: day('2019-06-30') }).personId;
    await issuePayslip(w.t.ctx, { personId: carla, legalEntityId: w.brazil, month: '2019-06' });
    await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: carla, anchor: day('2019-06-30') });

    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    expect(batch.items.map(item => item.personId).sort()).toEqual([w.ana, carla].sort());
    const approved = await expectAuditEvent(w.t, { action: 'privacy.disposal_batch.approved', reason: 'Quarterly review' }, () =>
      approveDisposal(w.t.ctx, { batchId: batch.id, reason: 'Quarterly review' }, { expectedVersion: batch.version }));
    expect(approved).toMatchObject({ state: 'approved', approvedBy: w.t.session.user.id, approvalReason: 'Quarterly review' });

    // A hold placed after the proposal keeps Carla's record.
    await placeHold(w.t.ctx, { scope: { personId: carla, activity: payslips.activity }, reason: 'Inspection by the labour authority' });
    erased.length = 0;
    const executed = await expectAuditEvent(w.t, { action: 'privacy.disposal_batch.executed' }, () => executeDisposal(w.t.ctx, { batchId: batch.id }));
    expect(Object.fromEntries(executed.items.map(item => [item.personId, item.outcome]))).toEqual({ [w.ana]: 'disposed', [carla]: 'held' });
    expect(erased).toEqual([{ activity: payslips.activity, personId: w.ana, legalEntityId: w.brazil }]);

    expect(await payslipsOf(w.t, w.ana)).toEqual([]);
    expect(await payslipsOf(w.t, carla)).toHaveLength(1);
    expect(await payslipsOf(w.t, w.bruno)).toHaveLength(1);
    expect(await verifyEvidenceChain(w.t.ctx, {})).toMatchObject({ valid: true });

    const events = await auditEventsOf(w.t);
    expect(events.filter(event => event.action === 'privacy.retention.disposed')).toEqual([expect.objectContaining({ subject: expect.objectContaining({ personId: w.ana }) })]);
    expect(await retentionStateOf(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana })).toMatchObject({ state: 'disposed' });
    expect(await failure(endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana, anchor: day('2026-01-01') })))
      .toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.privacy.errors.already_disposed' });

    // Executing again changes nothing; approving again is refused.
    expect((await executeDisposal(w.t.ctx, { batchId: batch.id })).items).toEqual(executed.items);
    expect(await failure(approveDisposal(w.t.ctx, { batchId: batch.id }))).toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.privacy.errors.batch_not_proposed' });
  });

  it('runs the execution through the scheduler right after approval', async () => {
    const w = await world();
    await retained(w);
    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    expect(await failure(executeDisposal(w.t.ctx, { batchId: batch.id }))).toMatchObject({ i18nKey: 'huvela.privacy.errors.batch_not_approved' });
    await approveDisposal(w.t.ctx, { batchId: batch.id });
    await runDue(w.t.ctx);
    expect(await disposalBatchOf(w.t.ctx, { id: batch.id })).toMatchObject({ state: 'executed', items: [{ personId: w.ana, outcome: 'disposed' }] });
    expect(await payslipsOf(w.t, w.ana)).toEqual([]);
  });

  it('proposes on its own on the day a record falls due', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    await endPurpose(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.bruno, anchor: day('2022-01-20') });
    await runDue(w.t.ctx);
    expect(await listDisposalBatches(w.t.ctx, {})).toEqual([]);
    clock.set(Instant.parse('2027-01-20T00:30:00.000Z'));
    await runDue(w.t.ctx);
    const [batch] = await listDisposalBatches(w.t.ctx, {});
    expect(batch).toMatchObject({ state: 'proposed', proposedBy: null, items: [{ personId: w.bruno, dueOn: '2027-01-20' }] });
  });

  it('reports a missing batch and keeps batches to their Organization', async () => {
    const w = await world();
    await retained(w);
    const batch = (await proposeDisposal(w.t.ctx, {}))!;
    expect((await failure(disposalBatchOf(w.t.ctx, { id: newId() }))).code).toBe('not_found');
    const other = await w.t.otherOrganization({ permissions: ALL });
    expect((await failure(approveDisposal(other.ctx, { batchId: batch.id }))).code).toBe('not_found');
  });
});

describe('Legal Holds', () => {
  it('are placed and lifted with their Permission and a reason, and listed', async () => {
    const w = await world({ permissions: ['huvela.privacy.view'] });
    expect((await failure(placeHold(w.t.ctx, { scope: { personId: w.ana }, reason: 'Claim' }))).code).toBe('no_permission');
    w.t.session.grant('huvela.holds.manage');
    expect(await failure(placeHold(w.t.ctx, { scope: { personId: w.ana }, reason: '' }))).toMatchObject({ i18nKey: 'huvela.privacy.errors.reason_required' });
    expect(await failure(placeHold(w.t.ctx, { scope: { activity: 'nobody.nothing' }, reason: 'Claim' }))).toMatchObject({ i18nKey: 'huvela.privacy.errors.unknown_activity' });

    const hold = await placeHold(w.t.ctx, { scope: { legalEntityId: w.brazil }, reason: 'Inspection' });
    expect(await listHolds(w.t.ctx, {})).toEqual([expect.objectContaining({ id: hold.id, legalEntityId: w.brazil, personId: null, inForce: true })]);
    const lifted = await expectAuditEvent(w.t, { action: 'privacy.legal_hold.lifted', reason: 'Inspection closed' }, () =>
      liftHold(w.t.ctx, { id: hold.id, reason: 'Inspection closed' }));
    expect(lifted).toMatchObject({ inForce: false, liftReason: 'Inspection closed' });
    expect(await listHolds(w.t.ctx, {})).toEqual([]);
    expect(await listHolds(w.t.ctx, { includeLifted: true })).toHaveLength(1);
    expect(await failure(liftHold(w.t.ctx, { id: hold.id, reason: 'Again' }))).toMatchObject({ i18nKey: 'huvela.privacy.errors.hold_already_lifted' });
  });
});

describe('merging two Persons', () => {
  it('moves retention states and holds to the surviving Person', async () => {
    const w = await world();
    await retained(w);
    await placeHold(w.t.ctx, { scope: { personId: w.ana }, reason: 'Claim' });
    const survivor = w.t.people.addPerson({ name: 'Ana Ferraz Lima' });
    const repoint = mergeRepoints().find(item => item.module === 'privacy')!;
    const merge = defineCommand('fixture.merge', async (ctx, input: { from: Id; to: Id }) => {
      await repoint.repoint(ctx, input);
      await recordTestAuditEvent(ctx);
    });
    await merge(w.t.ctx, { from: w.ana, to: survivor });
    expect(await retentionStateOf(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: survivor })).toMatchObject({ state: 'retained_restricted', dueOn: '2025-01-10' });
    expect(await retentionStateOf(w.t.ctx, { activity: payslips.activity, legalEntityId: w.brazil, personId: w.ana })).toMatchObject({ state: 'active' });
    expect((await listHolds(w.t.ctx, {})).map(hold => hold.personId)).toEqual([survivor]);
  });
});
