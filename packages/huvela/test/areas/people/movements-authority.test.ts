/**
 * Movements decided elsewhere (ADR 0175, ADR 0082) through the area's entry point: a Movement
 * created `authorized` from a resolved record of a registered authority kind, refused for an
 * unresolved or changed revision, another subject, an unlisted type, a used authority or a
 * different payload; the release (the stale check, the pack's review, the write, idempotent); the
 * withdrawal of one Movement of a package; the expiry of an unused authority by due work; the kind
 * `people.movement_case`, a termination's own Approval Case, applied at the Communication; typed
 * errors, audit events and the events published.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AuthorityFinding, type AuthorizedPayload, applyAuthorized, authorityPayloadHash, authorizeMovement, chainOf, confirmRelationship, createPerson, draftRelationship, facts,
  movementDetail, peoplePortAdapter, proposeMovement, registerAuthorityKind, requestTermination, submitMovement, withdrawAuthorized,
} from '../../../server/areas/people';
import { peopleMovementAuthority } from '../../../server/areas/people/schema';
import { saveUnit } from '../../../server/areas/org';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import type { Id } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { runDue } from '../../../server/kernel/scheduler';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, accessAdministrator, createTestContext, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities } from '../../support';
import { placementFacts, placementStructure } from './placement';

// Test the People authority contract independently of its Journeys consumer.
vi.mock('../../../server/composition/journeys/offboarding', () => ({ register: () => {} }));

const day = (text: string) => LocalDate.parse(text);
/** The test clock's today (TEST_NOW). */
const TODAY = day('2026-11-14');
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

/** The records of the test authority kind, by reference: what a Decision Package would hold. */
const decisions = new Map<string, AuthorityFinding>();
const TEST_KIND = 'test.decision_package';

const cleanups: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  decisions.clear();
  while (cleanups.length > 0) cleanups.pop()!();
});

function registerTestKind(): void {
  cleanups.push(registerAuthorityKind({
    kind: TEST_KIND,
    async verify(_ctx, { ref }) {
      return decisions.get(ref) ?? null;
    },
  }));
}

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface Hired {
  readonly id: Id;
  readonly personId: Id;
}

async function hire(t: TestContext, legalEntityId: Id, name: string): Promise<Hired> {
  names += 1;
  const personId = (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Prado ${names}`, givenNames: name, familyNames: `Prado ${names}`, birthDate: day('1990-05-06') } })).id;
  const drafted = await draftRelationship(t.ctx, {
    personId, legalEntityId, kind: 'employee', start: day('2024-01-02'), contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: await placementFacts(t, legalEntityId, {}),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId };
}

interface World {
  readonly t: TestContext;
  readonly approver: TestContext;
  readonly report: Hired;
  readonly colleague: Hired;
  readonly unitId: Id;
  readonly jobId: Id;
}

async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const structure = await placementStructure(t);
  const unit = await saveUnit(t.ctx, { name: 'Expedição', parentId: structure.unitId, typeCode: 'department', defaultCostCentreId: structure.costCentreId, validFrom: day('2000-01-01') });
  const report = await hire(t, legalEntityId!, 'Caio');
  const colleague = await hire(t, legalEntityId!, 'Lia');
  const hrPerson = await hire(t, legalEntityId!, 'Helena');
  const approver = await t.asUser({ id: 'hr-approver', name: 'Helena HR' }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
  await linkFor(t, approver, hrPerson.personId);
  const admin = await accessAdministrator(t);
  await seen(approver);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  registerTestKind();
  return { t, approver, report, colleague, unitId: unit.id, jobId: structure.jobId };
}

/** A job change of `hired` to the second unit, as a Decision Package row would approve it. */
const moveTo = (w: World, hired: Hired, effectiveDate = '2026-12-01'): AuthorizedPayload => ({
  relationshipId: hired.id,
  type: 'job_change',
  effectiveDate: day(effectiveDate),
  reasonCode: 'lateral',
  changes: { assignment: { unitId: w.unitId, jobId: w.jobId } },
});

/** Records a resolved decision covering `payload` under `ref`. */
function decide(ref: string, payload: AuthorizedPayload, changes: Partial<AuthorityFinding> = {}): void {
  decisions.set(ref, { resolved: true, revision: `${ref}#1`, relationshipId: payload.relationshipId, types: ['job_change', 'pay_change'], payloadHash: authorityPayloadHash(payload), ...changes });
}

const unitOn = async (w: World, relationshipId: Id, date: LocalDate) => {
  const read = await facts(w.t.ctx, { relationshipId, date });
  const reading = read.groups.assignment;
  return reading?.state === 'known' ? (reading.value as { unitId: Id }).unitId : null;
};

const statusOn = async (w: World, relationshipId: Id, date: string) => {
  const read = await facts(w.t.ctx, { relationshipId, date: day(date) });
  const reading = read.groups.status;
  return reading?.state === 'known' ? (reading.value as { status: string }).status : null;
};

const eventsOf = (w: World, type: string, movementId: Id) => w.t.db.select().from(outboxEvent)
  .where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, type), eq(outboxEvent.subjectId, movementId)));

const authorityOf = async (w: World, movementId: Id) => {
  const [row] = await w.t.db.select().from(peopleMovementAuthority)
    .where(and(eq(peopleMovementAuthority.organizationId, w.t.organization.id), eq(peopleMovementAuthority.movementId, movementId)));
  return row!;
};

describe('authorising a Movement from a resolved record', () => {
  it('creates it authorized without touching the facts, then applies exactly that at release, once', async () => {
    const w = await world();
    const before = await unitOn(w, w.report.id, day('2026-12-01'));
    const payload = moveTo(w, w.report);
    decide('package-1/row-1', payload);
    const authorized = await expectAuditEvent(w.t, { action: 'people.movement.authorized', subject: { kind: 'movement', personId: w.report.personId } }, () =>
      authorizeMovement(w.t.ctx, { payload, authority: { kind: TEST_KIND, ref: 'package-1/row-1' } }));
    expect(authorized).toMatchObject({
      state: 'authorized',
      type: 'job_change',
      effectiveDate: '2026-12-01',
      authority: { kind: TEST_KIND, ref: 'package-1/row-1', state: 'authorized', expiresOn: LocalDate.addDays(TODAY, 30), payloadHash: authorityPayloadHash(payload) },
    });
    expect(await unitOn(w, w.report.id, day('2026-12-01'))).toBe(before);
    expect(await eventsOf(w, 'people.movement.applied.v1', authorized.movementId)).toEqual([]);
    expect((await movementDetail(w.t.ctx, { movementId: authorized.movementId })).state).toBe('authorized');
    const expiry = await w.t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, w.t.organization.id), eq(dueWork.kind, 'people.movementAuthorityExpiry')));
    expect(expiry.map(row => row.subjectId)).toEqual([authorized.movementId]);

    const applied = await expectAuditEvent(w.t, { action: 'people.movement.authority_used' }, () => applyAuthorized(w.t.ctx, { movementId: authorized.movementId }));
    expect(applied).toMatchObject({ state: 'applied', authority: { state: 'applied' } });
    expect(await unitOn(w, w.report.id, day('2026-12-01'))).toBe(w.unitId);
    expect(await unitOn(w, w.report.id, TODAY)).toBe(before);
    expect(await eventsOf(w, 'people.movement.applied.v1', authorized.movementId)).toHaveLength(1);
    const notices = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'people.movement_applied')));
    expect(notices.map(row => row.subjectId)).toContain(authorized.movementId);

    // Released again: nothing changes, and it says so in the trail.
    const again = await expectAuditEvent(w.t, { action: 'people.movement.release_repeated' }, () => applyAuthorized(w.t.ctx, { movementId: authorized.movementId }));
    expect(again).toMatchObject({ state: 'applied', version: applied.version });
    expect(await eventsOf(w, 'people.movement.applied.v1', authorized.movementId)).toHaveLength(1);
    expect((await authorityOf(w, authorized.movementId)).settledAt).not.toBeNull();
  });

  it('refuses an unresolved record, another subject, an unlisted type, a used authority, a different payload and an unknown kind', async () => {
    const w = await world();
    const payload = moveTo(w, w.report);
    const authorize = (ref: string, over: Partial<AuthorizedPayload> = {}, kind = TEST_KIND) =>
      authorizeMovement(w.t.ctx, { payload: { ...payload, ...over }, authority: { kind, ref } });

    await expect(authorize('missing')).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'authority_not_found' } });
    decide('unresolved', payload, { resolved: false });
    await expect(authorize('unresolved')).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'authority_not_resolved' } });
    decide('about-colleague', moveTo(w, w.colleague));
    await expect(authorize('about-colleague')).rejects.toMatchObject({ details: { rule: 'authority_other_subject' } });
    decide('pay-only', payload, { types: ['pay_change'] });
    await expect(authorize('pay-only')).rejects.toMatchObject({ details: { rule: 'authority_type_not_covered' } });
    decide('other-date', payload);
    await expect(authorize('other-date', { effectiveDate: day('2026-12-02') })).rejects.toMatchObject({ details: { rule: 'authority_payload_differs' } });
    await expect(authorize('other-date', { changes: { assignment: { unitId: w.unitId, jobId: (await placementStructure(w.t)).functionJobId } } }))
      .rejects.toMatchObject({ details: { rule: 'authority_payload_differs' } });
    await expect(authorize('other-date', {}, 'test.unknown_kind')).rejects.toMatchObject({ code: 'unsupported', details: { rule: 'authority_kind_unknown' } });
    await expect(authorize('other-date', { type: 'hire' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'type_not_authorizable' } });
    await expect(authorizeMovement(w.t.ctx, { payload, authority: { kind: TEST_KIND, ref: 'other-date' }, expiresOn: day('2026-11-01') }))
      .rejects.toMatchObject({ details: { rule: 'expiry_in_the_past' } });

    await authorize('other-date');
    await expect(authorize('other-date')).rejects.toMatchObject({ details: { rule: 'authority_used' } });
  });

  it('refuses to release when the record moved to another revision', async () => {
    const w = await world();
    const payload = moveTo(w, w.report);
    decide('package-2/row-1', payload);
    const authorized = await authorizeMovement(w.t.ctx, { payload, authority: { kind: TEST_KIND, ref: 'package-2/row-1' } });
    decide('package-2/row-1', payload, { revision: 'package-2/row-1#2' });
    await expect(applyAuthorized(w.t.ctx, { movementId: authorized.movementId })).rejects.toMatchObject({ details: { rule: 'authority_revision_changed' } });
    decide('package-2/row-1', payload, { resolved: false });
    await expect(applyAuthorized(w.t.ctx, { movementId: authorized.movementId })).rejects.toMatchObject({ details: { rule: 'authority_not_resolved' } });
    // The authority covers the date of a job change: the release cannot move it.
    decide('package-2/row-1', payload);
    await expect(applyAuthorized(w.t.ctx, { movementId: authorized.movementId, effectiveDate: day('2026-12-15') })).rejects.toMatchObject({ details: { rule: 'effective_date_covered' } });
    expect((await movementDetail(w.t.ctx, { movementId: authorized.movementId })).state).toBe('authorized');
  });

  it('sends a Movement whose basis changed back as stale at release, and ends its authority', async () => {
    const w = await world();
    const payload = moveTo(w, w.report, '2026-12-10');
    decide('package-3/row-1', payload);
    const authorized = await authorizeMovement(w.t.ctx, { payload, authority: { kind: TEST_KIND, ref: 'package-3/row-1' } });
    // Another change of the assignment, effective before, is applied meanwhile.
    const structure = await placementStructure(w.t);
    const draft = await proposeMovement(w.t.ctx, { relationshipId: w.report.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: { assignment: { unitId: structure.unitId, jobId: structure.functionJobId } } });
    const pending = await submitMovement(w.t.ctx, { movementId: draft.id }, { expectedVersion: draft.version });
    const state = await caseState(w.t.ctx, { caseId: pending.approvalCaseId! });
    await decideCase(w.approver.ctx, { caseId: pending.approvalCaseId!, outcome: 'approved' }, { expectedVersion: state!.version });

    const released = await expectAuditEvent(w.t, { action: 'people.movement.stale' }, () => applyAuthorized(w.t.ctx, { movementId: authorized.movementId }));
    expect(released).toMatchObject({ state: 'stale', authority: { state: 'stale' } });
    expect(await unitOn(w, w.report.id, day('2026-12-10'))).toBe(structure.unitId);
    const [ended] = await eventsOf(w, 'people.movementAuthority.ended.v1', authorized.movementId);
    expect(ended!.data).toMatchObject({ movementId: authorized.movementId, kind: TEST_KIND, ref: 'package-3/row-1', outcome: 'stale' });
    await expect(applyAuthorized(w.t.ctx, { movementId: authorized.movementId })).rejects.toMatchObject({ details: { rule: 'authority_stale' } });
  });
});

describe('withdrawing and expiring', () => {
  it('withdraws one Movement of a package and leaves the others', async () => {
    const w = await world();
    const first = moveTo(w, w.report);
    const second = moveTo(w, w.colleague);
    decide('package-4/row-1', first);
    decide('package-4/row-2', second);
    const one = await authorizeMovement(w.t.ctx, { payload: first, authority: { kind: TEST_KIND, ref: 'package-4/row-1' } });
    const two = await authorizeMovement(w.t.ctx, { payload: second, authority: { kind: TEST_KIND, ref: 'package-4/row-2' } });

    await expect(withdrawAuthorized(w.t.ctx, { movementId: one.movementId, reason: ' ' }, { expectedVersion: one.version })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    await expect(withdrawAuthorized(w.t.ctx, { movementId: one.movementId, reason: 'Fora do orçamento' }, { expectedVersion: one.version + 5 })).rejects.toMatchObject({ code: 'version_conflict' });
    const withdrawn = await expectAuditEvent(w.t, { action: 'people.movement.authority_withdrawn', reason: 'Fora do orçamento' }, () =>
      withdrawAuthorized(w.t.ctx, { movementId: one.movementId, reason: 'Fora do orçamento' }, { expectedVersion: one.version }));
    expect(withdrawn).toMatchObject({ state: 'withdrawn', authority: { state: 'withdrawn' } });
    const [ended] = await eventsOf(w, 'people.movementAuthority.ended.v1', one.movementId);
    expect(ended!.data).toMatchObject({ outcome: 'withdrawn', ref: 'package-4/row-1' });
    await expect(applyAuthorized(w.t.ctx, { movementId: one.movementId })).rejects.toMatchObject({ details: { rule: 'authority_withdrawn' } });
    await expect(withdrawAuthorized(w.t.ctx, { movementId: one.movementId, reason: 'De novo' }, { expectedVersion: withdrawn.version })).rejects.toMatchObject({ details: { rule: 'authority_withdrawn' } });

    expect(await applyAuthorized(w.t.ctx, { movementId: two.movementId })).toMatchObject({ state: 'applied' });
    expect(await unitOn(w, w.colleague.id, day('2026-12-01'))).toBe(w.unitId);
    expect(await unitOn(w, w.report.id, day('2026-12-01'))).not.toBe(w.unitId);
  });

  it('expires an authority left unused after its last day, by due work', async () => {
    const w = await world();
    const payload = moveTo(w, w.report, '2027-01-04');
    decide('package-5/row-1', payload);
    const authorized = await authorizeMovement(w.t.ctx, { payload, authority: { kind: TEST_KIND, ref: 'package-5/row-1' }, expiresOn: day('2026-11-20') });
    expect(authorized.authority.expiresOn).toBe('2026-11-20');

    const clock = w.t.clock as ReturnType<typeof manualClock>;
    clock.advance(Duration.hours(24 * 5));
    await runDue(w.t.ctx);
    expect((await movementDetail(w.t.ctx, { movementId: authorized.movementId })).state).toBe('authorized');

    clock.advance(Duration.hours(24 * 2));
    await runDue(w.t.ctx);
    expect((await movementDetail(w.t.ctx, { movementId: authorized.movementId })).state).toBe('withdrawn');
    const authority = await authorityOf(w, authorized.movementId);
    expect(authority).toMatchObject({ state: 'expired', reason: 'Not used by 2026-11-20' });
    const [ended] = await eventsOf(w, 'people.movementAuthority.ended.v1', authorized.movementId);
    expect(ended!.data).toMatchObject({ outcome: 'expired' });
    await expect(applyAuthorized(w.t.ctx, { movementId: authorized.movementId })).rejects.toMatchObject({ details: { rule: 'authority_expired' } });
  });
});

describe('a termination decided once and applied at the Communication (people.movement_case)', () => {
  const chapterOf = async (w: World, hired: Hired) => (await chainOf(w.t.ctx, { personId: hired.personId })).chapters.find(item => item.relationshipId === hired.id)!;

  it('is authorized by its own Approval Case, tells nobody, and applies on the date derived at the Communication', async () => {
    const w = await world();
    const chapter = await chapterOf(w, w.report);
    const requested = await requestTermination(w.t.ctx, {
      relationshipId: w.report.id,
      lastDay: day('2026-12-15'),
      reasonCode: 'dismissal_without_cause',
      authorizeOnApproval: { noticeRegime: 'in_lieu' },
    }, { expectedVersion: chapter.version });
    expect(requested.state).toBe('pending');
    expect(await authorityOf(w, requested.movementId)).toMatchObject({
      kind: 'people.movement_case',
      ref: requested.approvalCaseId,
      state: 'requested',
      covered: { relationshipId: w.report.id, type: 'termination', reasonCode: 'dismissal_without_cause', modality: 'dismissal', noticeRegime: 'in_lieu' },
    });

    const state = await caseState(w.t.ctx, { caseId: requested.approvalCaseId! });
    await expectAuditEvent(w.t, { action: 'people.movement.authorized' }, () =>
      decideCase(w.approver.ctx, { caseId: requested.approvalCaseId!, outcome: 'approved' }, { expectedVersion: state!.version }));
    expect((await movementDetail(w.t.ctx, { movementId: requested.movementId })).state).toBe('authorized');
    expect(await authorityOf(w, requested.movementId)).toMatchObject({ state: 'authorized', revision: `${requested.approvalCaseId}@1`, expiresOn: LocalDate.addDays(TODAY, 30) });
    expect(await statusOn(w, w.report.id, '2027-01-10')).toBe('active');
    expect(await eventsOf(w, 'people.movement.applied.v1', requested.movementId)).toEqual([]);
    const told = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'people.movement_applied'), eq(notification.subjectId, requested.movementId)));
    expect(told).toEqual([]);

    // Communicated later than planned: the pack's derived date replaces the planned one.
    const applied = await applyAuthorized(w.t.ctx, { movementId: requested.movementId, effectiveDate: day('2026-12-21') });
    expect(applied).toMatchObject({ state: 'applied', effectiveDate: '2026-12-21', authority: { state: 'applied' } });
    expect(await statusOn(w, w.report.id, '2026-12-20')).toBe('active');
    expect(await statusOn(w, w.report.id, '2026-12-21')).toBe('ended');
    expect(await eventsOf(w, 'people.movement.applied.v1', requested.movementId)).toHaveLength(1);
  });

  it('is asked of a termination only, with its invariants, and ends with a case that is not approved', async () => {
    const w = await world();
    const structure = await placementStructure(w.t);
    const draft = await proposeMovement(w.t.ctx, { relationshipId: w.colleague.id, type: 'job_change', effectiveDate: day('2026-12-01'), changes: { assignment: { unitId: w.unitId, jobId: structure.jobId } } });
    await expect(submitMovement(w.t.ctx, { movementId: draft.id, authorizeOnApproval: { noticeRegime: 'worked' } }, { expectedVersion: draft.version }))
      .rejects.toMatchObject({ details: { rule: 'authority_type_not_covered' } });

    const chapter = await chapterOf(w, w.report);
    await expect(requestTermination(w.t.ctx, {
      relationshipId: w.report.id, lastDay: day('2026-12-15'), reasonCode: 'dismissal_without_cause', authorizeOnApproval: { noticeRegime: 'sometime' as never },
    }, { expectedVersion: chapter.version })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_notice_regime' } });
    // The authority covers the Modality: a termination whose reason names none must give it.
    await expect(requestTermination(w.t.ctx, {
      relationshipId: w.report.id, lastDay: day('2026-12-15'), reasonCode: 'retirement', authorizeOnApproval: { noticeRegime: 'none' },
    }, { expectedVersion: chapter.version })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'modality_required' } });

    const requested = await requestTermination(w.t.ctx, {
      relationshipId: w.report.id, lastDay: day('2026-12-15'), reasonCode: 'dismissal_without_cause', authorizeOnApproval: { noticeRegime: 'worked' },
    }, { expectedVersion: chapter.version });
    const state = await caseState(w.t.ctx, { caseId: requested.approvalCaseId! });
    await decideCase(w.approver.ctx, { caseId: requested.approvalCaseId!, outcome: 'rejected', comment: 'Não aprovado' }, { expectedVersion: state!.version });
    expect((await movementDetail(w.t.ctx, { movementId: requested.movementId })).state).toBe('rejected');
    expect(await authorityOf(w, requested.movementId)).toMatchObject({ state: 'withdrawn' });
    await expect(applyAuthorized(w.t.ctx, { movementId: requested.movementId })).rejects.toMatchObject({ details: { rule: 'authority_withdrawn' } });
  });
});
