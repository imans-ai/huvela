/**
 * Operation groups `movements/batches` and `movements/reorganizations` of the `people` area through
 * the area's entry point: a batch from a filter and the same batch from a changes sheet; an invalid
 * row blocking submission; approval applying every row in the deciding transaction and a failure
 * applying none; the split when no route covers the whole batch; removal, addition and staleness
 * after submission; a row corrected alone; a Reorganization merging two units previewed, approved,
 * applied future-dated and cancelled before its date; one submitted plan per unit; typed errors,
 * audit events, a version conflict; the access cases as data; the demo.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addBatchRows, batchDetail, cancelReorganization, confirmRelationship, correctMovement, createPerson, draftRelationship, facts, listBatches, listReorganizations,
  movementDetail, peoplePortAdapter, planReorganization, proposeBatch, proposeMovement, removeBatchRows, reorganizationDetail, submitBatch, submitMovement,
  submitReorganization, withdrawBatch, withdrawMovement,
} from '../../../server/areas/people';
import type { FactGroup } from '../../../server/areas/people/ports';
import { peopleMovement, peopleRelationship } from '../../../server/areas/people/schema';
import { saveUnit, unitTree } from '../../../server/areas/org';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { type Id, newId } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { type PeoplePort, providePeoplePort } from '../../../server/kernel/people-port';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { getLegalEntity } from '../../../server/kernel/structure';
import { createContext } from '../../../server/kernel/http';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeedsFor } from '../../support/demo';
import { story } from '../../../server/demo/story';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import listBatchesRoute from '../../../server/api/huvela/ui/people/batches.get';
import batchRoute from '../../../server/api/huvela/ui/people/batches/[batchId].get';
import listReorganizationsRoute from '../../../server/api/huvela/ui/people/reorganizations.get';
import reorganizationRoute from '../../../server/api/huvela/ui/people/reorganizations/[reorganizationId].get';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities,
} from '../../support';
import { placementFacts, placementStructure, replaceFactGroup } from './placement';

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage'];
const FUTURE = day('2026-12-01');
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (cleanups.length > 0) cleanups.pop()!();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

async function hire(t: TestContext, input: { legalEntityId: Id; name: string; unitId?: Id }): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `${input.name} Prado ${names}`, givenNames: input.name, familyNames: `Prado ${names}`, birthDate: day('1990-05-06') } })).id;
  const structure = await placementStructure(t);
  const replace = input.unitId ? { assignment: { unitId: input.unitId, jobId: structure.jobId } } : {};
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId: input.legalEntityId, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: await placementFacts(t, input.legalEntityId, replace),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

/** A Grant of a default Access Profile (by key) for a user, over the Legal Entities given (every one by default). */
async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: readonly Id[] | null = null): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, ...(legalEntityIds === null ? { justification: 'Test Grant across Legal Entities' } : {}), reason: 'Test' });
}

/** A decider holding the HR generalist profile, linked to a Person of their own. */
async function hrApprover(t: TestContext, key: string, legalEntityId: Id, legalEntityIds: readonly Id[] | null = null): Promise<TestContext> {
  const own = await hire(t, { legalEntityId, name: `Decisora ${key}` });
  const user = await t.asUser({ id: `approver-${key}`, name: `Approver ${key}` }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view', 'huvela.people.manage', 'huvela.org.manage'] });
  await linkFor(t, user, own.personId);
  await grantProfile(t, user, 'hr_generalist', legalEntityIds);
  return user;
}

interface World {
  readonly t: TestContext;
  readonly first: Id;
  readonly second: Id;
  readonly rootId: Id;
  /** A second unit under the test structure's root. */
  readonly unitId: Id;
  readonly ana: Hired;
  readonly bia: Hired;
  /** In the second Legal Entity. */
  readonly caio: Hired;
}

/** HR (the test user, a Grant over everyone), two Legal Entities, a second unit, two people in the first entity and one in the second. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [first, second] = await testLegalEntities(t, 2);
  const structure = await placementStructure(t);
  const unit = await saveUnit(t.ctx, { name: 'Qualidade', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
  const ana = await hire(t, { legalEntityId: first!, name: 'Ana' });
  const bia = await hire(t, { legalEntityId: first!, name: 'Bia' });
  const caio = await hire(t, { legalEntityId: second!, name: 'Caio' });
  return { t, first: first!, second: second!, rootId: structure.unitId, unitId: unit.id, ana, bia, caio };
}

async function decide(approver: TestContext, t: TestContext, caseId: Id | null, outcome: 'approved' | 'rejected' = 'approved') {
  const state = await caseState(t.ctx, { caseId: caseId! });
  return decideCase(approver.ctx, { caseId: caseId!, outcome, ...(outcome === 'rejected' ? { comment: 'Não aprovado' } : {}) }, { expectedVersion: state!.version });
}

const unitOn = async (t: TestContext, relationshipId: Id, date: LocalDate) => {
  const read = await facts(t.ctx, { relationshipId, date });
  const reading = read.groups.assignment;
  return reading?.state === 'known' ? (reading.value as { unitId: Id }).unitId : null;
};

const movementsOf = (t: TestContext, batchId: Id) => t.db.select().from(peopleMovement)
  .where(and(eq(peopleMovement.organizationId, t.organization.id), eq(peopleMovement.batchId, batchId)));

/** A transfer of the people given to the second unit, from a filter naming them. */
const transfer = (w: World, people: readonly Hired[], effectiveDate = FUTURE) => proposeBatch(w.t.ctx, {
  type: 'transfer',
  effectiveDate,
  filter: { relationshipIds: people.map(item => item.id) },
  common: { assignment: { unitId: w.unitId } },
});

describe('drafting a batch', () => {
  it('drafts the same Movements from a filter with common values and from the rows of a changes sheet', async () => {
    const w = await world();
    const fromFilter = await expectAuditEvent(w.t, { action: 'people.movement_batch.drafted', subject: { kind: 'people_movement_batch' } }, () => transfer(w, [w.ana, w.bia]));
    expect(fromFilter.excluded).toEqual([]);
    expect(fromFilter.batch).toMatchObject({ state: 'draft', source: 'filter', size: 2, legalEntityIds: [w.first], counts: { errors: 0 }, can: { submit: true } });
    expect(fromFilter.batch.rows.map(row => row.relationshipId).sort()).toEqual([w.ana.id, w.bia.id].sort());
    expect(fromFilter.batch.rows[0]!.groups).toEqual([expect.objectContaining({ code: 'assignment' })]);

    const fromRows = await proposeBatch(w.t.ctx, {
      type: 'transfer',
      effectiveDate: FUTURE,
      rows: [w.ana, w.bia].map(item => ({ relationshipId: item.id, changes: { assignment: { unitId: w.unitId } } })),
    });
    expect(fromRows.batch.source).toBe('sheet');
    const values = async (batchId: Id) => (await movementsOf(w.t, batchId)).map(row => [row.relationshipId, row.type, row.effectiveDate, row.changes] as const).sort();
    expect(JSON.stringify(await values(fromRows.batch.id))).toEqual(JSON.stringify(await values(fromFilter.batch.id)));
  });

  it('drafts a batch from a run of the changes sheet, and writes nothing else', async () => {
    const w = await world();
    await grantFor(w.t, w.t, { capabilities: [...HR, 'huvela.import.prepare', 'huvela.import.commit'] });
    registerImportJobs({ clock: w.t.clock });
    const numbers = await w.t.db.select({ id: peopleRelationship.id, number: peopleRelationship.registrationNumber }).from(peopleRelationship)
      .where(eq(peopleRelationship.organizationId, w.t.organization.id));
    const number = (id: Id) => numbers.find(row => row.id === id)!.number!;
    const legal = await getLegalEntity(w.t.ctx, { id: w.first });
    const lines = [
      'Legal entity [legal_entity],Registration number [registration_number],Movement type [movement_type],Effective date [effective_date],Unit [unit]',
      ...[w.ana, w.bia].map(item => `${legal.taxId},${number(item.id)},transfer,2026-12-01,Qualidade`),
    ];
    const run = await startRun(w.t.ctx, { files: [{ name: 'people.movement-changes.csv', content: Buffer.from(lines.join('\n'), 'utf8').toString('base64') }], mode: 'changes', cutoverDate: day('2026-01-01') });
    await validateRun(w.t.ctx, { runId: run.id }, { expectedVersion: run.version });
    await w.t.jobs.run({ name: VALIDATE_JOB });
    const validated = await getRun(w.t.ctx, { runId: run.id });
    expect(validated.state, JSON.stringify(validated)).toBe('validated');
    await commitRun(w.t.ctx, { runId: run.id }, { expectedVersion: validated.version });
    await w.t.jobs.run({ name: COMMIT_JOB });
    const done = await getRun(w.t.ctx, { runId: run.id });
    expect(done.state, JSON.stringify(done)).toBe('committed');

    const [batch] = await listBatches(w.t.ctx, {});
    expect(batch).toMatchObject({ state: 'draft', source: 'sheet', size: 2, type: 'transfer', effectiveDate: '2026-12-01' });
    const rows = await movementsOf(w.t, batch!.id);
    expect(rows.map(row => row.state)).toEqual(['draft', 'draft']);
    expect(rows.every(row => (row.changes.assignment as { unitId: Id }).unitId === w.unitId)).toBe(true);
    // Nothing is written to the facts until the batch is approved.
    expect(await unitOn(w.t, w.ana.id, FUTURE)).toBe(w.rootId);
  });

  it('refuses a filter or rows that are not a batch, and a relationship outside the author\'s population', async () => {
    const w = await world();
    await expect(proposeBatch(w.t.ctx, { type: 'hire' as never, effectiveDate: FUTURE, filter: { relationshipIds: [w.ana.id] }, common: { assignment: { unitId: w.unitId } } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.people.movements_batches.errors.type_not_batchable' });
    await expect(proposeBatch(w.t.ctx, { type: 'transfer', effectiveDate: FUTURE, filter: { relationshipIds: [w.ana.id] }, rows: [] }))
      .rejects.toMatchObject({ i18nKey: 'huvela.people.movements_batches.errors.filter_or_rows' });
    await expect(proposeBatch(w.t.ctx, { type: 'transfer', effectiveDate: FUTURE, filter: { personIds: [newId()] }, common: { assignment: { unitId: w.unitId } } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.people.movements_batches.errors.batch_empty' });

    const narrow = await w.t.asUser({ id: 'hr-second', name: 'HR second' }, { permissions: ['huvela.movements.manage'] });
    await grantFor(w.t, narrow, { capabilities: ['huvela.movements.manage'], legalEntityIds: [w.second] });
    await expect(proposeBatch(narrow.ctx, { type: 'transfer', effectiveDate: FUTURE, rows: [{ relationshipId: w.ana.id, changes: { assignment: { unitId: w.unitId } } }] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.people.movements_batches.errors.outside_population' });
    // A filter never reaches past the author's population: only the second entity's person joins.
    const filtered = await proposeBatch(narrow.ctx, { type: 'transfer', effectiveDate: FUTURE, filter: { filters: {} }, common: { assignment: { unitId: w.unitId } } });
    expect(filtered.batch.rows.map(row => row.relationshipId)).toEqual([w.caio.id]);
  });

  it('freezes membership: a later match of the filter never joins', async () => {
    const w = await world();
    const proposed = await proposeBatch(w.t.ctx, { type: 'transfer', effectiveDate: FUTURE, filter: { filters: {} }, common: { assignment: { unitId: w.unitId } } });
    const later = await hire(w.t, { legalEntityId: w.first, name: 'Dora' });
    const view = await batchDetail(w.t.ctx, { batchId: proposed.batch.id });
    expect(view.size).toBe(proposed.batch.size);
    expect(view.rows.map(row => row.relationshipId)).not.toContain(later.id);
  });

  it('cannot submit a batch with an invalid row', async () => {
    const w = await world();
    const proposed = await proposeBatch(w.t.ctx, {
      type: 'transfer',
      effectiveDate: FUTURE,
      rows: [{ relationshipId: w.ana.id, changes: { assignment: { unitId: w.unitId } } }, { relationshipId: w.bia.id, changes: { assignment: { unitId: newId() } } }],
    });
    expect(proposed.batch.counts.errors).toBeGreaterThan(0);
    expect(proposed.batch.can.submit).toBe(false);
    expect(proposed.batch.rows.find(row => row.relationshipId === w.bia.id)!.findings.some(finding => finding.severity === 'error')).toBe(true);
    await expect(submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.people.movements_batches.errors.batch_has_errors' });
  });
});

describe('deciding a batch', () => {
  it('opens one case over every row, and applies every row in the deciding transaction', async () => {
    const w = await world();
    const approver = await hrApprover(w.t, 'all', w.first);
    const proposed = await transfer(w, [w.ana, w.bia, w.caio]);
    await expect(submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version + 1 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const submitted = await expectAuditEvent(w.t, { action: 'people.movement_batch.submitted' }, () => submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version }));
    expect(submitted).toMatchObject({ status: 'submitted', batch: { state: 'pending', size: 3 } });
    const rows = await movementsOf(w.t, proposed.batch.id);
    expect(new Set(rows.map(row => row.approvalCaseId)).size).toBe(1);
    expect(rows.every(row => row.state === 'pending')).toBe(true);
    // A Movement of a batch is decided by its batch only.
    await expect(withdrawMovement(w.t.ctx, { movementId: rows[0]!.id }, { expectedVersion: rows[0]!.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.people.movements_engine.errors.decided_by_batch' });
    expect((await movementDetail(w.t.ctx, { movementId: rows[0]!.id })).actions).toMatchObject({ revise: false, submit: false, withdraw: false });

    await decide(approver, w.t, rows[0]!.approvalCaseId);
    const view = await batchDetail(w.t.ctx, { batchId: proposed.batch.id });
    expect(view.state).toBe('applied');
    for (const person of [w.ana, w.bia, w.caio]) {
      expect(await unitOn(w.t, person.id, FUTURE)).toBe(w.unitId);
      expect(await unitOn(w.t, person.id, day('2026-11-30'))).toBe(w.rootId);
    }
    const events = await auditEventsOf(w.t);
    const decided = events.filter(event => event.action === 'approvals.approval_case.decided').at(-1)!;
    expect(events.filter(event => event.action === 'people.movement.applied' && event.correlationId === decided.correlationId)).toHaveLength(3);
    expect(events.find(event => event.action === 'people.movement_batch.applied')!.correlationId).toBe(decided.correlationId);
    const [published] = await w.t.db.select().from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, 'people.batch.applied.v1')));
    expect(published!.data).toMatchObject({ batchId: proposed.batch.id, type: 'transfer', effectiveDate: '2026-12-01', reorganizationId: null });
    expect((published!.data as { movementIds: Id[] }).movementIds).toHaveLength(3);
  });

  it('applies none of the rows when one of them fails', async () => {
    const w = await world();
    const approver = await hrApprover(w.t, 'all', w.first);
    cleanups.push(replaceFactGroup(payGroup(w.bia.id)));
    const proposed = await proposeBatch(w.t.ctx, { type: 'pay_change', effectiveDate: FUTURE, filter: { relationshipIds: [w.ana.id, w.bia.id] }, common: { base_pay: { amount: '5000.00' } } });
    expect(proposed.batch.counts.errors).toBe(0);
    const submitted = await submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version });
    expect(submitted.status).toBe('submitted');
    const rows = await movementsOf(w.t, proposed.batch.id);
    await expect(decide(approver, w.t, rows[0]!.approvalCaseId)).rejects.toThrow();
    expect((await batchDetail(w.t.ctx, { batchId: proposed.batch.id })).state).toBe('pending');
    expect((await movementsOf(w.t, proposed.batch.id)).map(row => row.state)).toEqual(['pending', 'pending']);
  });

  it('splits a batch across two Legal Entities that no route covers whole, each part with its own case', async () => {
    const w = await world();
    await hrApprover(w.t, 'first', w.first, [w.first]);
    await hrApprover(w.t, 'second', w.second, [w.second]);
    const proposed = await transfer(w, [w.ana, w.caio]);
    const submitted = await expectAuditEvent(w.t, { action: 'people.movement_batch.split' }, () => submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version }));
    expect(submitted.status).toBe('split');
    if (submitted.status !== 'split') return;
    expect(submitted.batches.map(batch => [batch.state, batch.legalEntityIds, batch.splitFromId])).toEqual([
      ['pending', [w.first], proposed.batch.id],
      ['pending', [w.second], proposed.batch.id],
    ]);
    const original = await batchDetail(w.t.ctx, { batchId: proposed.batch.id });
    expect(original).toMatchObject({ state: 'split', splitInto: submitted.batches.map(batch => batch.id) });
    const cases = await Promise.all(submitted.batches.map(async batch => (await movementsOf(w.t, batch.id)).map(row => row.approvalCaseId)));
    expect(cases.flat().every(caseId => caseId !== null)).toBe(true);
    expect(cases[0]![0]).not.toBe(cases[1]![0]);
  });

  it('keeps the decisions when rows are removed, and starts again when rows are added', async () => {
    const w = await world();
    const approver = await hrApprover(w.t, 'all', w.first);
    const proposed = await transfer(w, [w.ana, w.bia]);
    await submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version });
    const pending = await batchDetail(w.t.ctx, { batchId: proposed.batch.id });
    const removed = await expectAuditEvent(w.t, { action: 'people.movement_batch.rows_removed' }, () =>
      removeBatchRows(w.t.ctx, { batchId: proposed.batch.id, relationshipIds: [w.bia.id], reason: 'Fica na equipe atual' }, { expectedVersion: pending.version }));
    expect(removed).toMatchObject({ state: 'pending', size: 1 });
    const added = await addBatchRows(w.t.ctx, { batchId: proposed.batch.id, rows: [{ relationshipId: w.caio.id }] }, { expectedVersion: removed.version });
    expect(added).toMatchObject({ state: 'pending', size: 2 });
    const rows = await movementsOf(w.t, proposed.batch.id);
    expect(rows.find(row => row.relationshipId === w.bia.id)!.state).toBe('withdrawn');
    const caseId = rows.find(row => row.relationshipId === w.ana.id)!.approvalCaseId;
    expect(rows.find(row => row.relationshipId === w.caio.id)!.approvalCaseId).toBe(caseId);
    await decide(approver, w.t, caseId);
    expect(await unitOn(w.t, w.ana.id, FUTURE)).toBe(w.unitId);
    expect(await unitOn(w.t, w.caio.id, FUTURE)).toBe(w.unitId);
    expect(await unitOn(w.t, w.bia.id, FUTURE)).toBe(w.rootId);
  });

  it('returns the batch to draft when a row went stale, and applies nothing', async () => {
    const w = await world();
    const approver = await hrApprover(w.t, 'all', w.first);
    const proposed = await transfer(w, [w.ana, w.bia]);
    await submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version });
    const structure = await placementStructure(w.t);
    const direct = await proposeMovement(w.t.ctx, { relationshipId: w.ana.id, type: 'job_change', effectiveDate: day('2026-11-20'), reasonCode: 'lateral', changes: { assignment: { unitId: w.rootId, jobId: structure.functionJobId } } });
    const sent = await submitMovement(w.t.ctx, { movementId: direct.id }, { expectedVersion: direct.version });
    await decide(approver, w.t, sent.approvalCaseId);
    const rows = await movementsOf(w.t, proposed.batch.id);
    await expectAuditEvent(w.t, { action: 'people.movement_batch.returned_stale' }, () => decide(approver, w.t, rows[0]!.approvalCaseId));
    const view = await batchDetail(w.t.ctx, { batchId: proposed.batch.id });
    expect(view).toMatchObject({ state: 'draft', staleCount: 1 });
    expect(view.rows.find(row => row.relationshipId === w.ana.id)!.stale).toBe(true);
    expect(await unitOn(w.t, w.bia.id, FUTURE)).toBe(w.rootId);
    // Submitted again, it is drafted on what is in force now and goes through.
    await submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: view.version });
    const again = await movementsOf(w.t, proposed.batch.id);
    await decide(approver, w.t, again[0]!.approvalCaseId);
    expect(await unitOn(w.t, w.ana.id, FUTURE)).toBe(w.unitId);
  });

  it('corrects one row of an applied batch alone', async () => {
    const w = await world();
    const approver = await hrApprover(w.t, 'all', w.first);
    const proposed = await transfer(w, [w.ana, w.bia], day('2026-11-01'));
    await submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version });
    const rows = await movementsOf(w.t, proposed.batch.id);
    await decide(approver, w.t, rows[0]!.approvalCaseId);
    const row = (await movementsOf(w.t, proposed.batch.id)).find(item => item.relationshipId === w.ana.id)!;
    const structure = await placementStructure(w.t);
    // The sheet named the wrong unit for Ana: her row alone is corrected to the right one.
    const right = await saveUnit(w.t.ctx, { name: 'Auditoria', parentId: w.rootId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
    const correction = await correctMovement(w.t.ctx, { movementId: row.id, changes: { assignment: { unitId: right.id, jobId: structure.jobId } }, reason: 'Unidade errada na planilha' });
    expect(correction.findings).toEqual([]);
    const sent = await submitMovement(w.t.ctx, { movementId: correction.id }, { expectedVersion: correction.version });
    await decide(approver, w.t, sent.approvalCaseId);
    expect(await unitOn(w.t, w.ana.id, day('2026-11-05'))).toBe(right.id);
    expect(await unitOn(w.t, w.bia.id, day('2026-11-05'))).toBe(w.unitId);
  });

  it('withdraws a batch being decided with its case and its Movements', async () => {
    const w = await world();
    await hrApprover(w.t, 'all', w.first);
    const proposed = await transfer(w, [w.ana]);
    await submitBatch(w.t.ctx, { batchId: proposed.batch.id }, { expectedVersion: proposed.batch.version });
    const pending = await batchDetail(w.t.ctx, { batchId: proposed.batch.id });
    await expect(withdrawBatch(w.t.ctx, { batchId: proposed.batch.id, reason: ' ' }, { expectedVersion: pending.version })).rejects.toMatchObject({ code: 'invalid_input' });
    const withdrawn = await withdrawBatch(w.t.ctx, { batchId: proposed.batch.id, reason: 'Mudança adiada' }, { expectedVersion: pending.version });
    expect(withdrawn.state).toBe('withdrawn');
    const [row] = await movementsOf(w.t, proposed.batch.id);
    expect(row!.state).toBe('withdrawn');
    expect((await caseState(w.t.ctx, { caseId: row!.approvalCaseId! }))!.state).toBe('cancelled');
  });
});

/** A pay group that holds amounts in memory and refuses to write one relationship's. */
const written: string[] = [];
function payGroup(refused: Id): FactGroup<{ amount: string }> {
  written.length = 0;
  return {
    id: 'base_pay',
    dataClass: 'compensation',
    labelKey: 'huvela.people.movements_engine.types.pay_change',
    async validate(_ctx, { proposed }) {
      return { value: { amount: String((proposed as { amount?: unknown } | null)?.amount ?? '') }, issues: [] };
    },
    async apply(_ctx, { relationshipId }) {
      if (relationshipId === refused) throw new Error('The pay group refused the row');
      written.push(relationshipId);
      return { rowId: newId() };
    },
    async read(_ctx, { relationshipIds }) {
      return new Map(relationshipIds.map(relationshipId => [relationshipId, { state: 'unknown' as const, timeline: 'test.base_pay', subjectId: relationshipId, knownFrom: null }]));
    },
    preview: (before, after) => [{ field: 'amount', before: before?.amount ?? null, after: after.amount }],
  };
}

describe('a Reorganization', () => {
  /** Sales and Marketing under the root, two people in Marketing and one in Sales. */
  async function merger() {
    const w = await world();
    const structure = await placementStructure(w.t);
    const sales = await saveUnit(w.t.ctx, { name: 'Vendas', parentId: w.rootId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
    const marketing = await saveUnit(w.t.ctx, { name: 'Marketing', parentId: w.rootId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
    const lia = await hire(w.t, { legalEntityId: w.first, name: 'Lia', unitId: marketing.id });
    const rui = await hire(w.t, { legalEntityId: w.first, name: 'Rui', unitId: marketing.id });
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    return { ...w, salesId: sales.id, marketingId: marketing.id, lia, rui };
  }
  const QUARTER = day('2027-01-01');

  it('previews a merger, is approved, applied future-dated and cancelled before its date', async () => {
    const w = await merger();
    const approver = await hrApprover(w.t, 'all', w.first);
    const operations = [{ op: 'rename' as const, unitId: w.salesId, name: 'Vendas e Marketing' }, { op: 'close' as const, unitId: w.marketingId }];
    const drafted = await expectAuditEvent(w.t, { action: 'people.reorganization.drafted', subject: { kind: 'people_reorganization' } }, () =>
      planReorganization(w.t.ctx, { name: 'Marketing em Vendas', effectiveDate: QUARTER, operations, unitMoves: [{ fromUnitId: w.marketingId, toUnitId: w.salesId }] }));
    expect(drafted).toMatchObject({ state: 'draft', moveCount: 2, issues: [], peopleLeft: [], can: { submit: true } });
    expect(drafted.moves.map(move => [move.relationshipId, move.fromUnitId, move.toUnitId]).sort()).toEqual([[w.lia.id, w.marketingId, w.salesId], [w.rui.id, w.marketingId, w.salesId]].sort());
    expect(drafted.chart.closed.map(unit => unit.id)).toEqual([w.marketingId]);
    expect(drafted.chart.after.find(unit => unit.id === w.salesId)).toMatchObject({ name: 'Vendas e Marketing', changes: ['renamed'] });
    // The same two sides as nodes and parent-to-child edges, for the planner's canvas.
    expect(drafted.structures.before.nodes.map(node => node.id)).toEqual(expect.arrayContaining([w.rootId, w.salesId, w.marketingId]));
    expect(drafted.structures.before.edges).toEqual(expect.arrayContaining([{ id: `${w.rootId}>${w.marketingId}`, source: w.rootId, target: w.marketingId }]));
    expect(drafted.structures.after.nodes.some(node => node.id === w.marketingId)).toBe(false);
    expect(drafted.structures.after.nodes.find(node => node.id === w.salesId)).toMatchObject({ name: 'Vendas e Marketing' });
    expect(drafted.structures.after.edges.some(edge => edge.target === w.marketingId)).toBe(false);
    expect(drafted.structures.after.edges).toEqual(expect.arrayContaining([{ id: `${w.rootId}>${w.salesId}`, source: w.rootId, target: w.salesId }]));
    expect(drafted.accessDiff).not.toBeNull();

    // Without the moves, the people would be left in the closing unit.
    const partial = await planReorganization(w.t.ctx, { name: 'Só o fechamento', effectiveDate: QUARTER, operations: [{ op: 'close', unitId: w.marketingId }] });
    expect(partial.peopleLeft.map(item => item.relationshipId).sort()).toEqual([w.lia.id, w.rui.id].sort());
    expect(partial.issues.map(issue => issue.rule)).toContain('people_left_in_closing_unit');
    await expect(submitReorganization(w.t.ctx, { reorganizationId: partial.id }, { expectedVersion: partial.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.people.movements_reorganizations.errors.plan_has_issues' });

    const submitted = await expectAuditEvent(w.t, { action: 'people.reorganization.submitted' }, () => submitReorganization(w.t.ctx, { reorganizationId: drafted.id }, { expectedVersion: drafted.version }));
    expect(submitted.state).toBe('pending');
    // A unit may be in only one submitted plan at a time.
    const rival = await planReorganization(w.t.ctx, { name: 'Outro plano', effectiveDate: QUARTER, operations: [{ op: 'rename', unitId: w.salesId, name: 'Comercial' }] });
    expect(rival.conflicts.map(conflict => conflict.planId)).toEqual([drafted.id]);
    await expect(submitReorganization(w.t.ctx, { reorganizationId: rival.id }, { expectedVersion: rival.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.people.movements_reorganizations.errors.plan_has_issues' });

    const pending = await reorganizationDetail(w.t.ctx, { reorganizationId: drafted.id });
    await decide(approver, w.t, pending.approvalCaseId);
    const applied = await reorganizationDetail(w.t.ctx, { reorganizationId: drafted.id });
    expect(applied).toMatchObject({ state: 'applied', batchId: expect.any(String), can: { cancel: true } });
    // Future-dated: nothing changes before the date; on it the people are in Sales and Marketing is closed.
    expect(await unitOn(w.t, w.lia.id, day('2026-12-31'))).toBe(w.marketingId);
    expect(await unitOn(w.t, w.lia.id, QUARTER)).toBe(w.salesId);
    expect(await unitOn(w.t, w.rui.id, QUARTER)).toBe(w.salesId);
    const after = await unitTree(w.t.ctx, { on: QUARTER });
    expect(after.units.some(unit => unit.id === w.marketingId)).toBe(false);
    expect(after.units.find(unit => unit.id === w.salesId)!.name).toBe('Vendas e Marketing');
    expect((await unitTree(w.t.ctx, { on: day('2026-12-31') })).units.some(unit => unit.id === w.marketingId)).toBe(true);
    const batch = await batchDetail(w.t.ctx, { batchId: applied.batchId! });
    expect(batch).toMatchObject({ state: 'applied', source: 'reorganization', reorganizationId: drafted.id, size: 2 });
    const [published] = await w.t.db.select().from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, 'people.reorganization.applied.v1')));
    expect(published!.data).toMatchObject({ reorganizationId: drafted.id, effectiveDate: '2027-01-01', closedUnitIds: [w.marketingId] });

    await expect(cancelReorganization(w.t.ctx, { reorganizationId: drafted.id, reason: 'x' }, { expectedVersion: applied.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const cancelled = await expectAuditEvent(w.t, { action: 'people.reorganization.cancelled' }, () =>
      cancelReorganization(w.t.ctx, { reorganizationId: drafted.id, reason: 'Fusão adiada' }, { expectedVersion: applied.version }));
    expect(cancelled.state).toBe('cancelled');
    expect(await unitOn(w.t, w.lia.id, QUARTER)).toBe(w.marketingId);
    const restored = await unitTree(w.t.ctx, { on: QUARTER });
    expect(restored.units.some(unit => unit.id === w.marketingId)).toBe(true);
    expect(restored.units.find(unit => unit.id === w.salesId)!.name).toBe('Vendas');
    expect((await listReorganizations(w.t.ctx, {})).map(plan => plan.state).sort()).toEqual(['cancelled', 'draft', 'draft']);
  });

  it('needs huvela.org.manage', async () => {
    const w = await merger();
    const outsider = await w.t.asUser({ id: 'no-org', name: 'Sem org' }, { permissions: ['huvela.movements.manage'] });
    await expect(listReorganizations(outsider.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(planReorganization(outsider.ctx, { name: 'X', effectiveDate: QUARTER, operations: [{ op: 'close', unitId: w.marketingId }] })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

const REINFORCEMENT_KEYS = ['relationship:operator-5', 'relationship:operator-6', 'relationship:maintenance-technician', 'relationship:maintenance-technician-2'];

describe('the demo', () => {
  it('seeds an applied batch, a draft batch, a batch with errors, a submitted plan and a draft that merges, moves, creates and closes', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const loaded = await loadDemo(createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] }), { seeds: demoSeedsFor('people') });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    realPeople(t);
    await grantFor(t, t, { capabilities: HR });

    const applied = await batchDetail(t.ctx, { batchId: s.id('movements-batches:hybrid-finance') });
    expect(applied).toMatchObject({ state: 'applied', type: 'transfer', size: 2 });
    const draft = await batchDetail(t.ctx, { batchId: s.id('movements-batches:logistics-reporting') });
    expect(draft).toMatchObject({ state: 'draft', type: 'reporting_change', size: 3, counts: { errors: 0 } });
    const reinforcement = await batchDetail(t.ctx, { batchId: s.id('movements-batches:maintenance-reinforcement') });
    expect(reinforcement).toMatchObject({ state: 'draft', type: 'transfer', size: 4, can: { submit: false } });
    // Position management is on in the demo: a row that moves someone to another unit without
    // naming a Position there is refused as well, so every row blocks the batch; the technician who
    // already works in Maintenance still fails because the row moves nobody.
    const blocked = reinforcement.rows.filter(row => row.findings.some(finding => finding.severity === 'error')).map(row => row.relationshipId).sort();
    expect(blocked).toEqual(REINFORCEMENT_KEYS.map(key => s.relationship(key).id).sort());
    const failing = reinforcement.rows
      .filter(row => row.findings.some(finding => finding.severity === 'error' && !finding.labelKey.startsWith('huvela.org.positions.')))
      .map(row => row.relationshipId);
    expect(failing).toEqual([s.relationship('relationship:maintenance-technician').id]);

    const submitted = await reorganizationDetail(t.ctx, { reorganizationId: s.id('movements-reorganizations:technology-to-group') });
    expect(submitted).toMatchObject({ state: 'pending', approvalCaseId: expect.any(String), can: { edit: false } });
    const plan = await reorganizationDetail(t.ctx, { reorganizationId: s.id('movements-reorganizations:marketing-into-sales') });
    expect(plan).toMatchObject({ state: 'draft', moveCount: 6, peopleLeft: [] });
    expect(plan.operations.map(operation => operation.op)).toEqual(['rename', 'close', 'create', 'move', 'close', 'rename']);
    // Only the rename of Technology stops it: the unit is in the submitted plan.
    expect(plan.issues.map(issue => issue.rule)).toEqual(['unit_in_other_plan']);
    expect(plan.conflicts).toEqual([{ planId: submitted.id, name: submitted.name, unitIds: [s.unit('unit:technology').id] }]);
    expect(plan.effectiveDate > loaded.anchor).toBe(true);
    expect(plan.chart.closed.map(unit => unit.id).sort()).toEqual([s.unit('unit:marketing').id, s.unit('unit:quality').id].sort());
    expect(plan.structures.after.nodes.some(node => node.name === 'Inteligência Comercial')).toBe(true);
    expect(plan.accessDiff).not.toBeNull();
  }, 300_000);
});

// ---------------------------------------------------------------------------------------------
// Access cases

async function arrangedBatch(t: TestContext, legalEntityId: Id): Promise<{ batchId: Id; relationshipId: Id }> {
  const structure = await placementStructure(t);
  const unit = await saveUnit(t.ctx, { name: `Destino ${newId().slice(0, 6)}`, parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
  const person = await hire(t, { legalEntityId, name: 'Matriz' });
  const proposed = await proposeBatch(t.ctx, { type: 'transfer', effectiveDate: FUTURE, filter: { relationshipIds: [person.id] }, common: { assignment: { unitId: unit.id } } });
  return { batchId: proposed.batch.id, relationshipId: person.id };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/people/batches/[batchId]',
  route: batchRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const arranged = await arrangedBatch(t, legalEntityId!);
    return { method: 'GET', params: { batchId: arranged.batchId } };
  },
  population: {
    capability: 'huvela.movements.manage',
    expect: 'absent',
    arrange: async (t, subject) => {
      const arranged = await arrangedBatch(t, subject.legalEntityId);
      return { request: { method: 'GET', params: { batchId: arranged.batchId } }, markers: [arranged.relationshipId] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/batches',
  route: listBatchesRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    await arrangedBatch(t, legalEntityId!);
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.body).toEqual([]),
});

async function arrangedPlan(t: TestContext): Promise<Id> {
  const structure = await placementStructure(t);
  const unit = await saveUnit(t.ctx, { name: 'Projetos', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
  const plan = await planReorganization(t.ctx, { name: 'Renomear Projetos', effectiveDate: day('2027-01-01'), operations: [{ op: 'rename', unitId: unit.id, name: 'Projetos Especiais' }] });
  return plan.id;
}

describeAccessCases({
  name: 'GET /api/huvela/ui/people/reorganizations/[reorganizationId]',
  route: reorganizationRoute,
  arrange: async t => ({ method: 'GET', params: { reorganizationId: await arrangedPlan(t) } }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/reorganizations',
  route: listReorganizationsRoute,
  arrange: async (t) => {
    await arrangedPlan(t);
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.body).toEqual([]),
});
