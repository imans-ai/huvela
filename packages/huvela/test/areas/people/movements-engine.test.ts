/**
 * Operation groups `movements/engine` and `movements/history` of the `people` area through the
 * area's entry point: propose, submit, approve through the default route with the facts written in
 * the deciding transaction; future-dated and retroactive Movements; reject, withdraw, staleness,
 * cancellation and Correction; who may start which type; a pack-required Acceptance; typed errors,
 * audit events, a version conflict; the Notification and the event; the career history per
 * audience; the access cases as data.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelMovement, confirmRelationship, correctMovement, createPerson, draftRelationship, facts, listMovements, movementConsequence, movementDetail, movementStart,
  myHistory, myMovementRequests, peoplePortAdapter, personHistory, proposeMovement, reportHistory, submitMovement, withdrawMovement,
} from '../../../server/areas/people';
import type { FactGroup } from '../../../server/areas/people/ports';
import { saveUnit } from '../../../server/areas/org';
import { genericPeopleRelationship } from '../../../server/packs/generic/people/relationship';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { caseState, decideCase, listRoutes, pendingApprovals } from '../../../server/kernel/approvals';
import { acceptDocument, acceptanceToShow, createTemplate } from '../../../server/kernel/documents';
import { acceptanceRequest } from '../../../server/kernel/documents/schema';
import { type Id, newId } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as managementDemo } from '../../../server/areas/people/management/demo';
import { demo as movementsDemo } from '../../../server/areas/people/movements/engine/demo';
import { demo as historyDemo } from '../../../server/areas/people/movements/history/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { bindStory } from '../../../server/demo/domain/story';
import { story } from '../../../server/demo/story';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { demo as documentsDemo } from '../../../server/kernel/documents/demo';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import listRoute from '../../../server/api/huvela/ui/people/movements.get';
import proposeRoute from '../../../server/api/huvela/ui/people/movements.post';
import consequenceRoute from '../../../server/api/huvela/ui/people/movements/consequence.post';
import detailRoute from '../../../server/api/huvela/ui/people/movements/[movementId].get';
import myHistoryRoute from '../../../server/api/huvela/ui/people/me/history.get';
import personHistoryRoute from '../../../server/api/huvela/ui/people/persons/[personId]/history.get';
import reportHistoryRoute from '../../../server/api/huvela/ui/people/team/[relationshipId]/history.get';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities,
} from '../../support';
import { contractTermsTimeline } from '../../../server/areas/people/relationships/core/timelines';
import { placementFacts, placementStructure, replaceFactGroup } from './placement';

const day = (text: string) => LocalDate.parse(text);
/** The test clock's today (TEST_NOW). */
const TODAY = day('2026-11-14');
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
// Movement pages list their Documents, which the documents module reads only for declared activities.
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

/** Serves the people port of every context of `t` from the people area, as the composition root does outside tests. */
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

async function person(t: TestContext, name = 'Bruna'): Promise<Id> {
  names += 1;
  return (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Teles ${names}`, givenNames: name, familyNames: `Teles ${names}`, birthDate: day('1988-03-04') } })).id;
}

async function hire(t: TestContext, input: { legalEntityId: Id; managerId?: Id; start?: string; name?: string }): Promise<Hired> {
  const personId = await person(t, input.name);
  const facts = await placementFacts(t, input.legalEntityId, input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {});
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId: input.legalEntityId, kind: 'employee', start: day(input.start ?? '2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts,
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

/** Gives a user a Grant of a default Access Profile (by key) over every Legal Entity. */
async function grantProfile(t: TestContext, user: TestContext, key: string): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
}

interface World {
  readonly t: TestContext;
  readonly legalEntityId: Id;
  /** The HR holder who decides the default route's stage. */
  readonly approver: TestContext;
  readonly boss: Hired;
  readonly report: Hired;
  readonly other: Hired;
  /** The boss's user: the manager of `report`, not of `other`. */
  readonly manager: TestContext;
  /** A second unit under the test structure's root. */
  readonly unitId: Id;
}

/** HR (the test user), an HR approver, a boss with a report, someone else, and a second unit. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const structure = await placementStructure(t);
  const unit = await saveUnit(t.ctx, { name: 'Qualidade', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
  const boss = await hire(t, { legalEntityId: legalEntityId!, name: 'Marta' });
  const report = await hire(t, { legalEntityId: legalEntityId!, managerId: boss.id, name: 'Rui' });
  const other = await hire(t, { legalEntityId: legalEntityId!, name: 'Olga' });
  const hrPerson = await hire(t, { legalEntityId: legalEntityId!, name: 'Helena' });
  const approver = await t.asUser({ id: 'hr-approver', name: 'Helena HR' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
  await linkFor(t, approver, hrPerson.personId);
  await grantProfile(t, approver, 'hr_generalist');
  const manager = await t.asUser({ id: 'boss', name: 'Marta Boss' }, { permissions: ['huvela.movements.request', 'huvela.team.use'] });
  await linkFor(t, manager, boss.personId);
  // The management group rebuilds who manages whom from the hires' events.
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, legalEntityId: legalEntityId!, approver, boss, report, other, manager, unitId: unit.id };
}

/** The assignment `report` would move to: the second unit, same Job. */
async function toUnit(w: World) {
  const structure = await placementStructure(w.t);
  return { assignment: { unitId: w.unitId, jobId: structure.jobId } };
}

/** Approves the Movement's open case as the HR approver. */
async function approve(w: World, caseId: Id | null, outcome: 'approved' | 'rejected' = 'approved') {
  const state = await caseState(w.t.ctx, { caseId: caseId! });
  return decideCase(w.approver.ctx, { caseId: caseId!, outcome, ...(outcome === 'rejected' ? { comment: 'Não aprovado' } : {}) }, { expectedVersion: state!.version });
}

const unitOn = async (w: World, relationshipId: Id, date: LocalDate) => {
  const read = await facts(w.t.ctx, { relationshipId, date });
  const reading = read.groups.assignment;
  return reading?.state === 'known' ? (reading.value as { unitId: Id }).unitId : null;
};

/** Proposes and submits a job change of `report` to the second unit. */
async function submitted(w: World, effectiveDate: string, as: TestContext = w.t) {
  const proposed = await proposeMovement(as.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day(effectiveDate), reasonCode: 'lateral', changes: await toUnit(w) });
  expect(proposed.findings, JSON.stringify(proposed.findings)).toEqual([]);
  return submitMovement(as.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
}

describe('proposing, submitting and approving', () => {
  it('proposes a draft with before and after, submits it to the default route and writes the facts when the case is approved', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const proposed = await expectAuditEvent(w.t, { action: 'people.movement.drafted', subject: { kind: 'movement' } }, () =>
      proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), reasonCode: 'lateral', changes: { assignment: { unitId: w.unitId, jobId: structure.jobId } } }));
    expect(proposed).toMatchObject({ state: 'draft', type: 'job_change', requestType: 'people.job_change', retroactive: false, findings: [] });
    expect(proposed.groupsView).toEqual([expect.objectContaining({ code: 'assignment', before: expect.objectContaining({ unitId: structure.unitId }), after: expect.objectContaining({ unitId: w.unitId }) })]);
    expect(proposed.review).toMatchObject({ statutory: 'unsupported', errors: [], acceptances: [] });
    // The shipped optional variants are there, retired until an administrator publishes one.
    expect(JSON.stringify(await listRoutes(w.t.ctx, {}))).toContain('manager_then_hr');

    const pending = await expectAuditEvent(w.t, { action: 'people.movement.submitted' }, () => submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version }));
    expect(pending).toMatchObject({ state: 'pending', approvalCaseId: expect.any(String) });
    expect(await unitOn(w, w.report.id, day('2026-12-02'))).toBe(structure.unitId);

    await approve(w, pending.approvalCaseId);
    const page = await movementDetail(w.t.ctx, { movementId: proposed.id });
    expect(page).toMatchObject({ state: 'applied', actions: { cancel: true, correct: false } });
    expect(await unitOn(w, w.report.id, day('2026-12-01'))).toBe(w.unitId);
    // Future-dated: not current until its date, and nothing was scheduled for that day.
    expect(await unitOn(w, w.report.id, TODAY)).toBe(structure.unitId);
    const scheduled = await w.t.db.select().from(dueWork).where(eq(dueWork.organizationId, w.t.organization.id));
    expect(scheduled.filter(row => row.kind.startsWith('people.movement'))).toEqual([]);

    const events = await auditEventsOf(w.t);
    const decided = events.filter(event => event.action === 'approvals.approval_case.decided').at(-1)!;
    const applied = events.find(event => event.action === 'people.movement.applied' && event.subject.id === proposed.id)!;
    expect(applied.correlationId).toBe(decided.correlationId);

    const [published] = await w.t.db.select().from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, 'people.movement.applied.v1'), eq(outboxEvent.subjectId, proposed.id)));
    expect(published!.data).toEqual({
      movementId: proposed.id, relationshipId: w.report.id, personId: w.report.personId, legalEntityId: w.legalEntityId, type: 'job_change', reasonClass: 'lateral',
      effectiveDate: '2026-12-01', factGroups: ['assignment'], correctsMovementId: null, batchId: null,
    });
    const notices = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'people.movement_applied')));
    expect(notices.map(row => row.subjectId)).toEqual([proposed.id]);
    expect(JSON.stringify(notices[0]!.params)).not.toContain(w.unitId);
  });

  it('writes nothing when the case is rejected or the Movement withdrawn', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const rejected = await submitted(w, '2026-12-01');
    await approve(w, rejected.approvalCaseId, 'rejected');
    expect((await movementDetail(w.t.ctx, { movementId: rejected.id })).state).toBe('rejected');
    const withdrawn = await submitted(w, '2026-12-05');
    const after = await expectAuditEvent(w.t, { action: 'people.movement.withdrawn' }, () =>
      withdrawMovement(w.t.ctx, { movementId: withdrawn.id, reason: 'Mudança de planos' }, { expectedVersion: withdrawn.version }));
    expect(after.state).toBe('withdrawn');
    expect((await caseState(w.t.ctx, { caseId: withdrawn.approvalCaseId! }))!.state).toBe('cancelled');
    expect(await unitOn(w, w.report.id, day('2027-01-01'))).toBe(structure.unitId);
  });

  it('returns the second of two pending Movements to its author as stale when the first is applied', async () => {
    const w = await world();
    const first = await submitted(w, '2026-12-01');
    const structure = await placementStructure(w.t);
    const secondDraft = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-10'), changes: { assignment: { unitId: w.unitId, jobId: structure.functionJobId } } });
    const second = await submitMovement(w.t.ctx, { movementId: secondDraft.id }, { expectedVersion: secondDraft.version });
    await approve(w, first.approvalCaseId);
    await expectAuditEvent(w.t, { action: 'people.movement.stale' }, () => approve(w, second.approvalCaseId));
    const page = await movementDetail(w.t.ctx, { movementId: second.id });
    expect(page).toMatchObject({ state: 'stale', actions: { revise: true, submit: false } });
    const notices = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'people.movement_stale')));
    expect(notices.map(row => row.subjectId)).toEqual([second.id]);
    // Proposed again, it is based on what is in force now and applies.
    const again = await proposeMovement(w.t.ctx, { id: second.id, relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-10'), changes: { assignment: { unitId: w.unitId, jobId: structure.functionJobId } } }, { expectedVersion: page.version });
    expect(again.state).toBe('draft');
    const resubmitted = await submitMovement(w.t.ctx, { movementId: second.id }, { expectedVersion: again.version });
    await approve(w, resubmitted.approvalCaseId);
    expect((await movementDetail(w.t.ctx, { movementId: second.id })).state).toBe('applied');
  });

  it('raises a Period Impact for a retroactive Movement', async () => {
    const w = await world();
    const payroll = definePeriodOwner({ owner: 'test-payroll-38', reopenPermission: 'huvela.test_payroll_38.reopen' });
    const read = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-10-15') });
    const reading = read.groups.assignment!;
    if (reading.state === 'not_applicable') throw new Error('the assignment always applies');
    const lock = await payroll.lock(w.t.ctx, { kind: 'competence', from: day('2026-10-01'), to: day('2026-11-01'), artifact: { kind: 'test_payroll_run', id: w.report.id }, uses: [reading] });
    const pending = await submitted(w, '2026-10-01');
    expect((await movementDetail(w.t.ctx, { movementId: pending.id })).retroactive).toBe(true);
    await approve(w, pending.approvalCaseId);
    expect(await payroll.impacts(w.t.ctx, { lockId: lock.id })).toEqual([expect.objectContaining({ timeline: 'people.assignment', subjectId: w.report.id })]);
  });
});

describe('cancelling and correcting', () => {
  it('cancels an applied future Movement and its future rows, and refuses to cancel one in effect', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const pending = await submitted(w, '2026-12-01');
    await approve(w, pending.approvalCaseId);
    const applied = await movementDetail(w.t.ctx, { movementId: pending.id });
    const cancelled = await expectAuditEvent(w.t, { action: 'people.movement.cancelled' }, () =>
      cancelMovement(w.t.ctx, { movementId: pending.id, reason: 'A mudança não vai acontecer' }, { expectedVersion: applied.version }));
    expect(cancelled.state).toBe('cancelled');
    expect(await unitOn(w, w.report.id, day('2026-12-02'))).toBe(structure.unitId);
    const [event] = await w.t.db.select().from(outboxEvent)
      .where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, 'people.movement.cancelled.v1')));
    expect(event!.data).toMatchObject({ movementId: pending.id, effectiveDate: '2026-12-01', factGroups: ['assignment'] });
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });

    const past = await submitted(w, '2026-11-01');
    await approve(w, past.approvalCaseId);
    const inEffect = await movementDetail(w.t.ctx, { movementId: past.id });
    await expect(cancelMovement(w.t.ctx, { movementId: past.id, reason: 'Tarde demais' }, { expectedVersion: inEffect.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'already_effective' } });
  });

  it('corrects a past Movement with a Correction Movement that keeps what was believed before', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const past = await submitted(w, '2026-11-01');
    await approve(w, past.approvalCaseId);
    const before = w.t.clock.now();
    (w.t.clock as ReturnType<typeof manualClock>).advance(Duration.hours(1));
    const believed = await unitOn(w, w.report.id, day('2026-11-05'));
    expect(believed).toBe(w.unitId);
    const correction = await expectAuditEvent(w.t, { action: 'people.movement.correction_drafted' }, () =>
      correctMovement(w.t.ctx, { movementId: past.id, changes: { assignment: { unitId: w.unitId, jobId: structure.functionJobId } }, reason: 'O cargo foi registado errado' }));
    expect(correction).toMatchObject({ state: 'draft', correctsMovementId: past.id, requestType: 'people.correction_movement', effectiveDate: '2026-11-01', findings: [] });
    const pending = await submitMovement(w.t.ctx, { movementId: correction.id }, { expectedVersion: correction.version });
    await approve(w, pending.approvalCaseId);
    const read = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-11-05') });
    expect(read.groups.assignment).toMatchObject({ state: 'known', value: { jobId: structure.functionJobId }, kind: 'correction' });
    const knownBefore = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-11-05'), asKnownAt: before });
    expect(knownBefore.groups.assignment).toMatchObject({ state: 'known', value: { jobId: structure.jobId } });
    const original = await movementDetail(w.t.ctx, { movementId: past.id });
    expect(original).toMatchObject({ state: 'applied', corrections: [expect.objectContaining({ id: correction.id, state: 'applied' })] });
    await expect(correctMovement(w.t.ctx, { movementId: correction.id, changes: {}, reason: 'Outra vez' }))
      .rejects.toMatchObject({ details: { rule: 'correct_the_original' } });
  });
});

describe('a hire through its route', () => {
  it('submits a drafted hire to its route and confirms it when the case is approved', async () => {
    const w = await world();
    const personId = await person(w.t, 'Nina');
    const drafted = await draftRelationship(w.t.ctx, {
      personId, legalEntityId: w.legalEntityId, kind: 'employee', start: day('2026-12-01'), contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(w.t, w.legalEntityId),
    });
    const hireDraft = await movementDetail(w.t.ctx, { movementId: drafted.movementId });
    const pending = await submitMovement(w.t.ctx, { movementId: drafted.movementId }, { expectedVersion: hireDraft.version });
    expect(pending).toMatchObject({ state: 'pending', requestType: 'people.hire' });
    await expect(confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version }))
      .rejects.toMatchObject({ details: { rule: 'hire_awaiting_approval' } });
    await approve(w, pending.approvalCaseId);
    const read = await facts(w.t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-12-01') });
    expect(read.registrationNumber).not.toBeNull();
    expect((await movementDetail(w.t.ctx, { movementId: drafted.movementId })).state).toBe('applied');
  });

  it('lets the only holder of an one-person Organization decide under the recorded sole authority', async () => {
    const t = await createTestContext({ permissions: 'all' });
    realPeople(t);
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: HR });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const owner = await hire(t, { legalEntityId: legalEntityId!, name: 'Ivo' });
    const worker = await hire(t, { legalEntityId: legalEntityId!, name: 'Lia' });
    await linkFor(t, t, owner.personId);
    await grantProfile(t, t, 'administrator');
    const proposed = await proposeMovement(t.ctx, { relationshipId: worker.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: { contract_terms: { contractType: 'indefinite', weeklyHours: 36 } } });
    const pending = await submitMovement(t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    const state = await caseState(t.ctx, { caseId: pending.approvalCaseId! });
    await expect(decideCase(t.ctx, { caseId: pending.approvalCaseId!, outcome: 'approved' }, { expectedVersion: state!.version })).rejects.toMatchObject({ code: 'invalid_input' });
    await decideCase(t.ctx, { caseId: pending.approvalCaseId!, outcome: 'approved', statement: 'Sou a única pessoa que decide nesta organização.' }, { expectedVersion: state!.version });
    expect((await movementDetail(t.ctx, { movementId: proposed.id })).state).toBe('applied');
  });
});

describe('who may start a Movement', () => {
  it('lets a manager start a job change for a report and nothing for someone else\'s', async () => {
    const w = await world();
    const start = await movementStart(w.manager.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01') });
    expect(start).toMatchObject({ proposer: 'manager', groups: expect.arrayContaining([expect.objectContaining({ code: 'assignment', required: true })]) });
    const pending = await submitted(w, '2026-12-01', w.manager);
    expect(pending.state).toBe('pending');
    expect((await myMovementRequests(w.manager.ctx, {})).items.map(item => item.id)).toEqual([pending.id]);
    await expect(proposeMovement(w.manager.ctx, { relationshipId: w.other.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: await toUnit(w) }))
      .rejects.toMatchObject({ code: 'no_access' });
    await expect(proposeMovement(w.manager.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: { contract_terms: { weeklyHours: 30 } } }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'type_needs_hr' } });
    // The manager does not decide what they asked for; HR does.
    await approve(w, pending.approvalCaseId);
    expect((await movementDetail(w.manager.ctx, { movementId: pending.id })).state).toBe('applied');
  });
});

describe('the consequence panel', () => {
  it('shows a Movement\'s validation, before and after, the closed periods it touches and who would decide, saving nothing', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const payroll = definePeriodOwner({ owner: 'test-payroll-272', reopenPermission: 'huvela.test_payroll_272.reopen' });
    const read = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-10-15') });
    const reading = read.groups.assignment!;
    if (reading.state === 'not_applicable') throw new Error('the assignment always applies');
    const lock = await payroll.lock(w.t.ctx, { kind: 'competence', from: day('2026-10-01'), to: day('2026-11-01'), artifact: { kind: 'test_payroll_run', id: w.report.id }, uses: [reading] });

    const movements = async () => (await listMovements(w.t.ctx, { relationshipId: w.report.id })).total;
    const before = await movements();
    const consequence = await movementConsequence(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-10-01'), reasonCode: 'lateral', changes: await toUnit(w) });
    expect(consequence).toMatchObject({ type: 'job_change', effectiveDate: '2026-10-01', requestType: 'people.job_change', retroactive: true, findings: [] });
    expect(consequence.groupsView).toEqual([expect.objectContaining({ code: 'assignment', before: expect.objectContaining({ unitId: structure.unitId }), after: expect.objectContaining({ unitId: w.unitId }) })]);
    expect(consequence.periodImpacts).toEqual([{ lockId: lock.id, owner: 'test-payroll-272', kind: 'competence', from: '2026-10-01', to: '2026-11-01', groups: ['assignment'] }]);
    expect(consequence.approvers?.stages).toEqual([expect.objectContaining({ decidedBy: 'seats', approvers: [expect.objectContaining({ name: expect.stringContaining('Helena') })] })]);
    expect(await movements()).toBe(before);

    const future = await movementConsequence(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: await toUnit(w) });
    expect(future).toMatchObject({ retroactive: false, periodImpacts: [] });
  });

  it('shows what stops a Movement, and refuses one the viewer may not start', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const same = await movementConsequence(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: { assignment: { unitId: structure.unitId, jobId: structure.jobId } } });
    expect(same.findings).toEqual(expect.arrayContaining([expect.objectContaining({ severity: 'error', labelKey: 'huvela.people.movements_engine.errors.nothing_changes' })]));
    await expect(movementConsequence(w.manager.ctx, { relationshipId: w.other.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: await toUnit(w) }))
      .rejects.toMatchObject({ code: 'no_access' });
    await expect(movementConsequence(w.manager.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: {} }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'type_needs_hr' } });
  });
});

describe('typed errors and versions', () => {
  it('refuses what cannot be proposed, and a stale version', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    // The `pay` area registers `base_pay`, so a pay change is available and requires it.
    const unpaid = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'pay_change', effectiveDate: day('2026-12-01'), changes: {} });
    expect(unpaid.findings).toContainEqual(expect.objectContaining({ group: 'base_pay', labelKey: 'huvela.people.relationships_core.errors.group_required' }));
    await expect(proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'termination', effectiveDate: day('2026-12-01'), changes: {} }))
      .rejects.toMatchObject({ code: 'unsupported', details: { rule: 'type_not_available' } });
    await expect(proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), reasonCode: 'no_such_reason', changes: await toUnit(w) }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_reason' } });
    const nothing = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'transfer', effectiveDate: day('2026-12-01'), changes: { reporting_line: { mode: 'unit_head' } } });
    expect(nothing.findings.map(finding => finding.labelKey)).toContain('huvela.people.movements_engine.errors.transfer_moves_nothing');
    await expect(submitMovement(w.t.ctx, { movementId: nothing.id }, { expectedVersion: nothing.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'movement_has_findings' } });
    const draft = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: { assignment: { unitId: w.unitId, jobId: structure.jobId } } });
    await expect(submitMovement(w.t.ctx, { movementId: draft.id }, { expectedVersion: draft.version + 3 })).rejects.toMatchObject({ code: 'version_conflict' });
  });
});

describe('a pack-required Acceptance', () => {
  it('keeps the approved Movement pending until the person accepts its amendment', async () => {
    const w = await world();
    await createTemplate(w.t.ctx, { code: 'aditivo', name: 'Aditivo contratual', type: 'contract_amendment', dataClass: 'employment', title: 'Aditivo', body: '<p>Aditivo ao contrato.</p>' });
    const generic = genericPeopleRelationship.implementation;
    const review = generic.reviewMovement.bind(generic);
    vi.spyOn(generic, 'reviewMovement').mockImplementation((proposal, context, date) => ({
      ...review(proposal, context, date),
      acceptances: [{ code: 'contract_amendment', labelKey: 'huvela.people.movements_engine.review.acceptance', blocking: true }],
    }));
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'contract_change', effectiveDate: day('2026-12-01'), changes: { contract_terms: { contractType: 'indefinite', weeklyHours: 30 } } });
    expect(proposed.findings).toEqual([]);
    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    const approver = w.approver;
    approver.session.grant('huvela.documents.manage');
    await grantFor(w.t, approver, { capabilities: ['huvela.documents.manage'] });
    await expectAuditEvent(w.t, { action: 'people.movement.awaiting_acceptance' }, () => approve(w, pending.approvalCaseId));
    const page = await movementDetail(w.t.ctx, { movementId: proposed.id });
    expect(page).toMatchObject({ state: 'pending', acceptances: [expect.objectContaining({ state: 'pending' })] });
    expect(page.documents.map(item => item.type)).toEqual(['contract_amendment']);
    const [request] = await w.t.db.select().from(acceptanceRequest).where(eq(acceptanceRequest.organizationId, w.t.organization.id));
    expect(request).toMatchObject({ personId: w.report.personId, subjectId: proposed.id });

    // The person accepts; the recorded Acceptance applies the Movement.
    const self = await w.t.asUser({ id: 'rui', name: 'Rui' }, { permissions: ['huvela.self.use', 'huvela.documents.view'] });
    await linkFor(w.t, self, w.report.personId);
    const shown = await acceptanceToShow(self.ctx, { requestId: request!.id });
    await acceptDocument(self.ctx, { requestId: request!.id, contentHash: shown.contentHash, confirmed: true }, { expectedVersion: shown.request.version });
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    expect((await movementDetail(w.t.ctx, { movementId: proposed.id })).state).toBe('applied');
  });
});

/** A pay fact group of class `compensation`, like the one the `pay` area registers, held in memory. */
function payGroup(): FactGroup<{ amount: string }> {
  const rows: { id: Id; relationshipId: Id; from: LocalDate; value: { amount: string } }[] = [];
  return {
    id: 'base_pay',
    dataClass: 'compensation',
    labelKey: 'huvela.people.movements_engine.types.pay_change',
    async validate(_ctx, { proposed }) {
      const amount = String((proposed as { amount?: unknown } | null)?.amount ?? '');
      return { value: { amount }, issues: amount === '' ? [{ field: ['amount'], labelKey: 'test.amount_required' }] : [] };
    },
    async apply(_ctx, { relationshipId, value, effectiveDate }) {
      const id = newId();
      rows.push({ id, relationshipId, from: effectiveDate, value });
      return { rowId: id };
    },
    async read(_ctx, { relationshipIds, date }) {
      const out = new Map();
      for (const relationshipId of relationshipIds) {
        const row = rows.filter(item => item.relationshipId === relationshipId && LocalDate.compare(item.from, date) <= 0).at(-1);
        out.set(relationshipId, row
          ? { state: 'known', id: row.id, from: row.from, to: null, value: row.value, kind: 'change', reason: null, origin: null, recordedAt: TEST_NOW, recordedBy: 'test', timeline: 'test.base_pay', subjectId: relationshipId }
          : { state: 'unknown', timeline: 'test.base_pay', subjectId: relationshipId, knownFrom: rows.find(item => item.relationshipId === relationshipId)?.from ?? null });
      }
      return out;
    },
    preview: (before, after) => [{ field: 'amount', before: before?.amount ?? null, after: after.amount }],
  };
}

describe('the career history', () => {
  it('shows a manager a pay change without its amounts, and HR with them', async () => {
    const w = await world();
    cleanups.push(replaceFactGroup(payGroup()));
    const proposed = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'pay_change', effectiveDate: day('2026-11-01'), reasonCode: 'merit', changes: { base_pay: { amount: '5432.10' } } });
    expect(proposed.findings).toEqual([]);
    const pending = await submitMovement(w.t.ctx, { movementId: proposed.id }, { expectedVersion: proposed.version });
    await approve(w, pending.approvalCaseId);
    const team = await reportHistory(w.manager.ctx, { relationshipId: w.report.id });
    expect(JSON.stringify(team)).not.toContain('5432.10');
    expect(team.chapters[0]!.entries.find(entry => entry.source === 'movement' && entry.type === 'pay_change')).toMatchObject({ groups: [{ code: 'base_pay', hidden: true, label: [] }] });
    const hr = await personHistory(w.t.ctx, { personId: w.report.personId });
    expect(JSON.stringify(hr)).toContain('5432.10');
    // The pay lane: a placeholder period for the manager, the amount for HR.
    expect(team.chapters[0]!.lanes.find(lane => lane.code === 'base_pay')).toMatchObject({ hidden: true, periods: [{ from: '2026-11-01', to: null, hidden: true, label: [] }] });
    expect(hr.chapters[0]!.lanes.find(lane => lane.code === 'base_pay')).toMatchObject({ hidden: false, periods: [{ from: '2026-11-01', hidden: false, label: [{ text: '5432.10' }] }] });
    expect(hr.chapters[0]!.entries.find(entry => entry.source === 'movement' && entry.type === 'pay_change')).toMatchObject({ groups: [{ code: 'base_pay', hidden: false, label: [{ text: '5432.10' }] }] });
  });

  it('draws a lane per fact group with its periods, the Movement behind each, and the imported and corrected ones', async () => {
    const w = await world();
    const pending = await submitted(w, '2026-11-01');
    await approve(w, pending.approvalCaseId);
    // A period loaded by an Import Run, and a Correction of it.
    const terms = await contractTermsTimeline.at(w.t.ctx, { subjectId: w.report.id, date: day('2025-01-01') });
    if (terms.state !== 'known') throw new Error('expected contract terms');
    const value = terms.value as Record<string, unknown>;
    await contractTermsTimeline.change(w.t.ctx, { subjectId: w.report.id, from: day('2025-03-01'), value: { ...value, weeklyHours: '36' } as never, origin: { importRunId: newId() } });
    await contractTermsTimeline.correct(w.t.ctx, { subjectId: w.report.id, from: day('2025-06-01'), value: { ...value, weeklyHours: '38' } as never, reason: 'Teste', origin: { movementId: pending.id } });

    const hr = await personHistory(w.t.ctx, { personId: w.report.personId });
    const lanes = hr.chapters[0]!.lanes;
    // The lanes of the groups registered here; the Working-time Arrangement's (worktime) follows.
    expect(lanes.map(lane => lane.code).filter(code => code !== 'worktime.arrangement')).toEqual(['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'pay.recurring', 'pay_placement', 'base_pay']);
    expect(lanes.filter(lane => lane.periods.length === 0).map(lane => lane.code)).toEqual(['pay.recurring', 'pay_placement']);
    expect(lanes.every(lane => !lane.hidden)).toBe(true);
    expect(lanes[0]!.periods).toEqual([expect.objectContaining({ from: '2024-01-02', to: null, label: [{ key: 'huvela.people.relationships_core.states.active' }], imported: false, corrected: false })]);
    const assignment = lanes.find(lane => lane.code === 'assignment')!.periods;
    expect(assignment.map(period => [period.from, period.to])).toEqual([['2024-01-02', '2026-11-01'], ['2026-11-01', null]]);
    expect(assignment[1]!.movementId).toBe(pending.id);
    expect(assignment[0]!.movementId).not.toBeNull();
    expect(assignment.every(period => period.label.length === 2 && period.label.every(part => 'text' in part))).toBe(true);
    const contract = lanes.find(lane => lane.code === 'contract_terms')!.periods;
    expect(contract.map(period => [period.from, period.imported, period.corrected])).toEqual([['2024-01-02', false, false], ['2025-03-01', true, false], ['2025-06-01', false, true]]);
    expect(contract[1]!.label).toContainEqual({ key: 'huvela.people.relationships_core.hours_per_week', params: { hours: '36' } });
    // The Movement markers' references: the job change is an entry of the same chapter.
    expect(hr.chapters[0]!.entries.some(entry => entry.source === 'movement' && entry.id === pending.id)).toBe(true);
    // A Movement's changes are in the same words as the lanes (QA round 3): names and copy keys, no ids or codes.
    const hire = hr.chapters[0]!.entries.find(entry => entry.source === 'movement' && entry.type === 'hire');
    if (hire?.source !== 'movement') throw new Error('expected the hire');
    const words = Object.fromEntries(hire.groups.map(group => [group.code, group.label]));
    expect(words.status).toEqual([{ key: 'huvela.people.relationships_core.states.active' }]);
    expect(words.assignment).toEqual(lanes.find(lane => lane.code === 'assignment')!.periods[0]!.label);
    expect(words.work_setting).toEqual(lanes.find(lane => lane.code === 'work_setting')!.periods[0]!.label);
    expect(words.reporting_line).toEqual(lanes.find(lane => lane.code === 'reporting_line')!.periods[0]!.label);
    expect(words.cost_allocation).toEqual(lanes.find(lane => lane.code === 'cost_allocation')!.periods[0]!.label);
    expect(JSON.stringify(hire.groups)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it('shows each audience what it may see', async () => {
    const w = await world();
    const pending = await submitted(w, '2026-11-01');
    await approve(w, pending.approvalCaseId);
    const hr = await personHistory(w.t.ctx, { personId: w.report.personId });
    const entries = hr.chapters[0]!.entries.filter(entry => entry.source === 'movement');
    expect(entries.map(entry => entry.source === 'movement' ? [entry.type, entry.reasonCode] : null)).toEqual([['job_change', 'lateral'], ['hire', null]]);
    const team = await reportHistory(w.manager.ctx, { relationshipId: w.report.id });
    const jobChange = team.chapters[0]!.entries.find(entry => entry.source === 'movement' && entry.type === 'job_change');
    expect(jobChange).toMatchObject({ reasonCode: null, reasonClass: 'lateral' });
    await expect(reportHistory(w.manager.ctx, { relationshipId: w.other.id }).then(view => view.chapters)).resolves.toEqual([]);
    const self = await w.t.asUser({ id: 'rui', name: 'Rui' }, { permissions: ['huvela.self.use'] });
    await linkFor(w.t, self, w.report.personId);
    const mine = await myHistory(self.ctx, {});
    expect(mine.chapters).toHaveLength(1);
    expect(mine.chapters[0]!.entries.every(entry => entry.source !== 'movement' || entry.reasonCode === null)).toBe(true);
    const colleague = await w.t.asUser({ id: 'colega', name: 'Colega' }, { permissions: ['huvela.team.use'] });
    await linkFor(w.t, colleague, w.other.personId);
    expect((await reportHistory(colleague.ctx, { relationshipId: w.report.id })).chapters).toEqual([]);
    const list = await listMovements(w.t.ctx, { relationshipId: w.report.id });
    expect(list.items.map(item => item.type).sort()).toEqual(['hire', 'job_change']);
  });
});

describe('the demo', () => {
  it('seeds a pending job change, the accepted transfer to Manaus, a cancelled and a corrected Movement and History content', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const loaded = await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'access', demo: accessDemo },
        { module: 'documents', demo: documentsDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-management', demo: { dependsOn: ['people-relationships'], seed: managementDemo.seed } },
        { module: 'people-movements', demo: { dependsOn: ['people-management', 'documents', 'access'], seed: movementsDemo.seed } },
        { module: 'people-movements-history', demo: { dependsOn: ['people-movements'], seed: historyDemo.seed } },
      ],
    });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const bound = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    await grantFor(t, t, { capabilities: HR });
    const all = await listMovements(t.ctx, { limit: 200 });
    const byId = (key: string) => all.items.find(item => item.id === bound.id(key));
    expect(byId(story.cases.pendingJobChange)).toMatchObject({ type: 'job_change', state: 'pending', approvalCaseId: expect.any(String) });
    expect(byId(story.cases.futureTransferToManaus)).toMatchObject({ type: 'transfer', state: 'applied', effectiveDate: LocalDate.addDays(loaded.anchor, 30) });
    const transfer = await movementDetail(t.ctx, { movementId: bound.id(story.cases.futureTransferToManaus) });
    expect(transfer.acceptances).toEqual([expect.objectContaining({ state: 'accepted' })]);
    expect(all.items.some(item => item.state === 'cancelled')).toBe(true);
    expect(all.items.some(item => item.correctsMovementId !== null && item.state === 'applied')).toBe(true);
    expect(all.items.filter(item => item.type !== 'hire' && item.state === 'applied').length).toBeGreaterThanOrEqual(5);
    // The consequence panel's draft changes two fact groups and raises one pack warning.
    expect(all.items.find(item => item.id === bound.id('movements-engine:consequence-draft'))).toMatchObject({ type: 'job_change', state: 'draft', reasonCode: 'demotion', groups: ['assignment', 'contract_terms'] });
    const panelDraft = await movementDetail(t.ctx, { movementId: bound.id('movements-engine:consequence-draft') });
    expect(panelDraft.review?.warnings).toHaveLength(1);
    // The pending job change waits in the HR generalist persona's Inbox.
    const hr = await t.asUser({ id: 'demo-persona:hr_generalist', name: 'HR persona' }, { permissions: ['huvela.approvals.decide'] });
    const steps = await pendingApprovals(hr.ctx, {});
    expect(steps.map(item => item.caseId)).toContain(byId(story.cases.pendingJobChange)!.approvalCaseId);

    // The History tab of the marketing coordinator: six lanes over five years, an imported period,
    // a week where a transfer and a contract change overlap, and a corrected Movement.
    const camila = bound.relationship('relationship:marketing-coordinator');
    const history = await personHistory(t.ctx, { personId: camila.personId });
    const lanes = history.chapters[0]!.lanes;
    // The lanes of the groups registered here; the Working-time Arrangement's (worktime) follows.
    expect(lanes.map(lane => lane.code).filter(code => code !== 'worktime.arrangement')).toEqual(['status', 'contract_terms', 'work_setting', 'assignment', 'cost_allocation', 'reporting_line', 'pay.recurring', 'pay_placement', 'base_pay']);
    expect(lanes.filter(lane => lane.periods.length === 0).map(lane => lane.code)).toEqual(['pay.recurring', 'pay_placement']);
    expect(lanes.filter(lane => lane.periods.length > 0).map(lane => lane.periods[0]!.from)).toEqual(Array(lanes.length - 2).fill(camila.start));
    expect(LocalDate.compare(camila.start, LocalDate.addDays(loaded.anchor, -4 * 366))).toBeLessThan(0);
    const contract = lanes.find(lane => lane.code === 'contract_terms')!.periods;
    expect(contract[0]).toMatchObject({ imported: true });
    const hybrid = lanes.find(lane => lane.code === 'work_setting')!.periods.at(-1)!;
    const hours = contract.at(-1)!;
    expect(Math.abs(LocalDate.daysBetween(hybrid.from, hours.from))).toBeLessThan(7);
    expect(lanes.find(lane => lane.code === 'cost_allocation')!.periods).toHaveLength(2);
    expect(lanes.find(lane => lane.code === 'reporting_line')!.periods.some(period => period.corrected)).toBe(true);
    const withAll = await personHistory(t.ctx, { personId: camila.personId, includeAll: true });
    const movementsOf = (view: typeof history) => view.chapters[0]!.entries.filter(entry => entry.source === 'movement');
    expect(movementsOf(withAll).some(entry => entry.source === 'movement' && entry.state === 'cancelled')).toBe(true);
    expect(movementsOf(withAll).some(entry => entry.source === 'movement' && entry.correction)).toBe(true);
    expect(movementsOf(history).some(entry => entry.source === 'movement' && entry.corrected)).toBe(true);
    // The Person Record's "as of" scrubber has her Movements on at least five dates.
    expect(new Set(movementsOf(history).map(entry => entry.date)).size).toBeGreaterThanOrEqual(5);
  }, 240_000);
});

// ---------------------------------------------------------------------------------------------
// Access cases as data

/** A Movement drafted for a new hire in a Legal Entity, by the matrix's arranging user. */
async function arrangedMovement(t: TestContext, legalEntityId: Id): Promise<{ movementId: Id; relationship: Hired }> {
  const relationship = await hire(t, { legalEntityId });
  const structure = await placementStructure(t);
  const proposed = await proposeMovement(t.ctx, { relationshipId: relationship.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: { assignment: { unitId: structure.unitId, jobId: structure.functionJobId } } });
  return { movementId: proposed.id, relationship };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/people/movements',
  route: listRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    await arrangedMovement(t, legalEntityId!);
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [], total: 0 }),
  population: {
    capability: 'huvela.movements.manage',
    expect: 'absent',
    arrange: async (t, subject) => {
      const arranged = await arrangedMovement(t, subject.legalEntityId);
      return { request: { method: 'GET' }, markers: [arranged.movementId] };
    },
  },
  dataClasses: {
    capability: 'huvela.movements.manage',
    classes: ['employment'],
    fields: ['effectiveDate', 'groups'],
    arrange: async (t, subject) => {
      await arrangedMovement(t, subject.legalEntityId);
      return { request: { method: 'GET' } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/movements/[movementId]',
  route: detailRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { method: 'GET', params: { movementId: (await arrangedMovement(t, legalEntityId!)).movementId } };
  },
  population: {
    capability: 'huvela.movements.manage',
    arrange: async (t, subject) => {
      const arranged = await arrangedMovement(t, subject.legalEntityId);
      return { request: { method: 'GET', params: { movementId: arranged.movementId } }, markers: [arranged.movementId] };
    },
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/movements',
  route: proposeRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'POST', body: { relationshipId: relationship.id, type: 'contract_change', effectiveDate: '2026-12-01', changes: { contract_terms: { weeklyHours: 30 } } } };
  },
  // The other Organization holds the Permission but not the relationship: nothing is proposed.
  anotherOrganization: response => expect(response.status).toBe(404),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/movements/consequence',
  route: consequenceRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'POST', body: { relationshipId: relationship.id, type: 'contract_change', effectiveDate: '2026-12-01', changes: { contract_terms: { weeklyHours: 30 } } } };
  },
  // The other Organization holds the Permission but not the relationship: nothing is shown.
  anotherOrganization: response => expect(response.status).toBe(404),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/history',
  route: personHistoryRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'GET', params: { personId: relationship.personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ chapters: [] }),
  population: {
    capability: 'huvela.people.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const relationship = await hire(t, { legalEntityId: subject.legalEntityId });
      return { request: { method: 'GET', params: { personId: relationship.personId } }, markers: [relationship.id] };
    },
  },
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['employment'],
    fields: ['entries', 'start'],
    arrange: async (t, subject) => {
      const relationship = await hire(t, { legalEntityId: subject.legalEntityId });
      return { request: { method: 'GET', params: { personId: relationship.personId } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/team/[relationshipId]/history',
  route: reportHistoryRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const relationship = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'GET', params: { relationshipId: relationship.id } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ chapters: [] }),
  population: {
    capability: 'huvela.team.use',
    expect: 'absent',
    arrange: async (t, subject) => {
      const relationship = await hire(t, { legalEntityId: subject.legalEntityId });
      return { request: { method: 'GET', params: { relationshipId: relationship.id } }, markers: [relationship.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/me/history',
  route: myHistoryRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.body).toMatchObject({ chapters: [] }),
});
