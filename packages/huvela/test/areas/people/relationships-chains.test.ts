/**
 * Operation group `relationships/chains` of the `people` area through the area's entry point: a
 * termination with a future last day (active until then, cancelled before it), a retroactive one
 * (Period Impact), a reinstatement that keeps the ended row as known before, a rehire with a new
 * Registration Number, a conversion from intern to employee, a transfer between Legal Entities
 * applied all or none after both approvals, the pack's chain verdicts, typed errors, audit events,
 * a version conflict, the manager's Notification, the access cases and the demo.
 */
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelMovement, chainOf, confirmRelationship, correctChain, createPerson, draftRelationship, draftSuccessor, facts, formerWorkers, leavingReports, movementDetail,
  peoplePortAdapter, reportHistory, requestReinstatement, requestTermination, transferToEntity, withdrawMovement,
} from '../../../server/areas/people';
import { genericPeopleRelationship } from '../../../server/packs/generic/people/relationship';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentsPrivacy } from '../../../server/kernel/documents/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { type Id, newId } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { drainOutbox } from '../../../server/kernel/outbox';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as managementDemo } from '../../../server/areas/people/management/demo';
import { demo as chainsDemo } from '../../../server/areas/people/relationships/chains/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import { bindStory } from '../../../server/demo/domain/story';
import { story } from '../../../server/demo/story';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import chainRoute from '../../../server/api/huvela/ui/people/persons/[personId]/chain.get';
import terminationRoute from '../../../server/api/huvela/ui/people/relationships/[relationshipId]/termination.post';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities,
} from '../../support';
import { placementFacts, testEstablishment } from './placement';

const day = (text: string) => LocalDate.parse(text);
const HR = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.documents.view', 'huvela.documents.manage'];
let names = 0;

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentsDefaults);
registerDefaults('people', peopleDefaults);
registerProcessingDeclarations(documentsPrivacy.map(declaration => ({ module: 'documents', declaration })));

/** Serves the people port of every context of `t` from the people area, as the composition root does outside tests. */
function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

interface Hired {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

async function person(t: TestContext, name = 'Bruna'): Promise<Id> {
  names += 1;
  return (await createPerson(t.ctx, { civilIdentity: { legalName: `${name} Duarte ${names}`, givenNames: name, familyNames: `Duarte ${names}`, birthDate: day('1987-06-09') } })).id;
}

async function hire(t: TestContext, input: { legalEntityId: Id; managerId?: Id; start?: string; name?: string; kind?: 'employee' | 'intern' }): Promise<Hired> {
  const personId = await person(t, input.name);
  const placed = await placementFacts(t, input.legalEntityId, input.managerId ? { reporting_line: { mode: 'explicit', managerRelationshipId: input.managerId } } : {});
  const intern = input.kind === 'intern';
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId: input.legalEntityId,
    kind: input.kind ?? 'employee',
    start: day(input.start ?? '2024-01-02'),
    contractTerms: intern ? { contractType: 'fixed_term', plannedEnd: day('2027-12-31') } : { contractType: 'indefinite', weeklyHours: 40 },
    facts: placed,
  });
  expect(drafted.findings.filter(finding => finding.severity === 'error'), JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { id: drafted.relationship.id, personId, legalEntityId: input.legalEntityId };
}

/** Gives a user a Grant of a default Access Profile (by key), over every Legal Entity or some. */
async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: Id[] | null = null): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant of an HR profile', reason: 'Test' });
}

interface World {
  readonly t: TestContext;
  readonly first: Id;
  readonly second: Id;
  /** HR approvers: one per Legal Entity. */
  readonly approvers: { readonly first: TestContext; readonly second: TestContext };
  readonly boss: Hired;
  readonly report: Hired;
  /** The boss's user: the manager of `report`. */
  readonly manager: TestContext;
}

/** HR (the test user), an HR approver per Legal Entity, a boss with a report, in the first of two Legal Entities. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(TEST_NOW) });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: HR });
  const [first, second] = await testLegalEntities(t, 2);
  const boss = await hire(t, { legalEntityId: first!, name: 'Marta' });
  const report = await hire(t, { legalEntityId: first!, managerId: boss.id, name: 'Rui' });
  const approver = async (legalEntityId: Id, id: string) => {
    const holder = await hire(t, { legalEntityId, name: 'Helena' });
    const user = await t.asUser({ id, name: `HR ${id}` }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] });
    await linkFor(t, user, holder.personId);
    await grantProfile(t, user, 'hr_generalist', [legalEntityId]);
    return user;
  };
  const approvers = { first: await approver(first!, 'hr-first'), second: await approver(second!, 'hr-second') };
  const manager = await t.asUser({ id: 'boss', name: 'Marta Boss' }, { permissions: ['huvela.movements.request', 'huvela.team.use'] });
  await linkFor(t, manager, boss.personId);
  expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
  return { t, first: first!, second: second!, approvers, boss, report, manager };
}

/** Approves a case as one approver. */
async function approve(as: TestContext, caseId: Id | null, outcome: 'approved' | 'rejected' = 'approved') {
  const state = await caseState(as.ctx, { caseId: caseId! });
  return decideCase(as.ctx, { caseId: caseId!, outcome, ...(outcome === 'rejected' ? { comment: 'Não aprovado' } : {}) }, { expectedVersion: state!.version });
}

/** The chapter of a relationship in its Person's chain, as HR sees it. */
async function chapterOf(t: TestContext, hired: Hired) {
  const chain = await chainOf(t.ctx, { personId: hired.personId });
  const chapter = chain.chapters.find(item => item.relationshipId === hired.id);
  if (!chapter) throw new Error('the relationship is not in the chain');
  return chapter;
}

const statusOn = async (t: TestContext, relationshipId: Id, date: string, asKnownAt?: string) => {
  const read = await facts(t.ctx, { relationshipId, date: day(date), ...(asKnownAt ? { asKnownAt } : {}) });
  const reading = read.groups.status;
  return reading?.state === 'known' ? (reading.value as { status: string }).status : null;
};

/** Fixtures for the upstream Offboarding Case, Notice and current Assessment required. */
async function offboardingOrigin(t: TestContext, hired: Hired, lastDay: string, reasonCode: string) {
  const ref = newId();
  const anchors = sql`${t.organization.id}, ${hired.personId}, ${hired.id}, ${hired.legalEntityId}`;
  const now = t.clock.now();
  const modality = reasonCode === 'resignation' ? 'resignation' : reasonCode === 'mutual_agreement' ? 'mutual_agreement' : 'dismissal';
  const initiator = modality === 'resignation' ? 'worker' : 'employer';
  await t.db.transaction(async (tx) => {
    await tx.execute(sql`insert into huvela.journeys_offboarding_case
      (id, organization_id, person_id, relationship_id, legal_entity_id, initiator, modality, reason_code, regime, state, disclosed, notice_revision)
      values (${ref}, ${anchors}, ${initiator}, ${modality}, ${reasonCode}, 'none', 'planning', false, 1)`);
    await tx.execute(sql`insert into huvela.journeys_notice
      (id, organization_id, person_id, relationship_id, legal_entity_id, case_id, revision, notifying_party, given_at, given_on,
        communicated, regime, base_days, proportional_days, source, last_day_worked, termination_date, pack)
      values (${newId()}, ${anchors}, ${ref}, 1, ${initiator}, ${now}, ${lastDay},
        false, 'none', 0, 0, 'organization', ${lastDay}, ${lastDay}, 'generic')`);
    await tx.execute(sql`insert into huvela.journeys_assessment
      (id, organization_id, person_id, relationship_id, legal_entity_id, case_id, revision, notice_revision, window_from, window_until, outcome, computed_at)
      values (${newId()}, ${anchors}, ${ref}, 1, 1, ${lastDay}, ${lastDay}, 'clear', ${now})`);
  });
  return { area: 'journeys', ref };
}

/** Requests and approves a termination with the last day given. */
async function terminated(w: World, hired: Hired, lastDay: string, reasonCode = 'resignation') {
  const chapter = await chapterOf(w.t, hired);
  const origin = await offboardingOrigin(w.t, hired, lastDay, reasonCode);
  const view = await requestTermination(w.t.ctx, { relationshipId: hired.id, lastDay: day(lastDay), reasonCode, origin }, { expectedVersion: chapter.version });
  await approve(w.approvers.first, view.approvalCaseId);
  return view;
}

describe('a termination', () => {
  it('keeps a future last day active until then, tells the manager, and is cancelled before the date', async () => {
    const w = await world();
    const chapter = await chapterOf(w.t, w.report);
    expect(chapter.actions).toMatchObject({ terminate: true, transfer: true, reinstate: false });
    const origin = await offboardingOrigin(w.t, w.report, '2026-11-30', 'resignation');
    const view = await expectAuditEvent(w.t, { action: 'people.movement.submitted', subject: { kind: 'movement' } }, () =>
      requestTermination(w.t.ctx, { relationshipId: w.report.id, lastDay: day('2026-11-30'), reasonCode: 'resignation', origin }, { expectedVersion: chapter.version }));
    expect(view).toMatchObject({ type: 'termination', state: 'pending', lastDay: '2026-11-30', effectiveDate: '2026-12-01', reasonCode: 'resignation', approvalCaseId: expect.any(String) });
    expect((await movementDetail(w.t.ctx, { movementId: view.movementId })).requestType).toBe('people.termination');
    // Nothing changes before the decision.
    expect(await statusOn(w.t, w.report.id, '2026-12-01')).toBe('active');

    await approve(w.approvers.first, view.approvalCaseId);
    expect(await statusOn(w.t, w.report.id, '2026-11-30')).toBe('active');
    expect(await statusOn(w.t, w.report.id, '2026-12-01')).toBe('ended');
    const ending = await chapterOf(w.t, w.report);
    expect(ending).toMatchObject({ end: '2026-11-30', actions: { cancelTermination: view.movementId, reinstate: false, terminate: false } });
    expect(ending.endings[0]).toMatchObject({ movementId: view.movementId, state: 'applied', lastDay: '2026-11-30' });

    // The manager hears of it from the management group, without the reason, and sees the report leaving.
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    const notices = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'people.report_leaving')));
    expect(notices.map(row => row.recipientPersonId)).toEqual([w.boss.personId]);
    expect(JSON.stringify(notices[0]!.params)).not.toContain('resignation');
    expect(await leavingReports(w.manager.ctx, {})).toEqual([expect.objectContaining({ relationshipId: w.report.id, lastDay: '2026-11-30' })]);

    // Cancelled through the engine before the date: open-ended again, the Movement kept.
    const applied = await movementDetail(w.t.ctx, { movementId: view.movementId });
    const cancelled = await expectAuditEvent(w.t, { action: 'people.movement.cancelled' }, () =>
      cancelMovement(w.t.ctx, { movementId: view.movementId, reason: 'A pessoa decidiu ficar' }, { expectedVersion: applied.version }));
    expect(cancelled.state).toBe('cancelled');
    expect(await statusOn(w.t, w.report.id, '2026-12-01')).toBe('active');
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    const reopened = await chapterOf(w.t, w.report);
    expect(reopened).toMatchObject({ end: null, actions: { terminate: true, cancelTermination: null } });
    expect(await leavingReports(w.manager.ctx, {})).toEqual([]);
  });

  it('raises a Period Impact for a past last day, and a reinstatement keeps the ended row as known before', async () => {
    const w = await world();
    const payroll = definePeriodOwner({ owner: 'test-payroll-42', reopenPermission: 'huvela.test_payroll_42.reopen' });
    const read = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-10-20') });
    const reading = read.groups.status!;
    if (reading.state === 'not_applicable') throw new Error('the status always applies');
    const lock = await payroll.lock(w.t.ctx, { kind: 'competence', from: day('2026-10-01'), to: day('2026-11-01'), artifact: { kind: 'test_payroll_run', id: w.report.id }, uses: [reading] });
    const number = read.registrationNumber;

    const ended = await terminated(w, w.report, '2026-10-15', 'dismissal_without_cause');
    expect((await movementDetail(w.t.ctx, { movementId: ended.movementId })).retroactive).toBe(true);
    expect(await payroll.impacts(w.t.ctx, { lockId: lock.id })).toEqual([expect.objectContaining({ timeline: 'people.relationship_status', subjectId: w.report.id })]);
    expect(await statusOn(w.t, w.report.id, '2026-10-16')).toBe('ended');

    const before = w.t.clock.now();
    (w.t.clock as ReturnType<typeof manualClock>).advance(Duration.hours(1));
    const chapter = await chapterOf(w.t, w.report);
    expect(chapter.actions).toMatchObject({ reinstate: true, cancelTermination: null, succeed: true });
    const reinstated = await expectAuditEvent(w.t, { action: 'people.movement.submitted' }, () =>
      requestReinstatement(w.t.ctx, { relationshipId: w.report.id }, { expectedVersion: chapter.version }));
    expect(reinstated).toMatchObject({ type: 'reinstatement', state: 'pending', effectiveDate: '2026-10-16', lastDay: null });
    await approve(w.approvers.first, reinstated.approvalCaseId);

    expect(await statusOn(w.t, w.report.id, '2026-10-16')).toBe('active');
    expect(await statusOn(w.t, w.report.id, '2026-10-16', before)).toBe('ended');
    const after = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-11-14') });
    expect(after.registrationNumber).toBe(number);
    const reopened = await chapterOf(w.t, w.report);
    expect(reopened.end).toBeNull();
    // The termination stays applied in the trail; nothing erased it.
    expect((await movementDetail(w.t.ctx, { movementId: ended.movementId })).state).toBe('applied');
  });

  it('withdraws a pending termination through the engine and resubmits one its approver returned', async () => {
    const w = await world();
    const chapter = await chapterOf(w.t, w.report);
    const origin = await offboardingOrigin(w.t, w.report, '2026-12-31', 'mutual_agreement');
    const view = await requestTermination(w.t.ctx, { relationshipId: w.report.id, lastDay: day('2026-12-31'), reasonCode: 'mutual_agreement', origin }, { expectedVersion: chapter.version });
    const waiting = await chapterOf(w.t, w.report);
    expect(waiting.actions).toMatchObject({ withdraw: view.movementId, terminate: false, transfer: false });
    await withdrawMovement(w.t.ctx, { movementId: view.movementId, reason: 'Erro de digitação' }, { expectedVersion: view.version });
    expect((await movementDetail(w.t.ctx, { movementId: view.movementId })).state).toBe('withdrawn');
    expect((await chapterOf(w.t, w.report)).actions.terminate).toBe(true);
  });
});

describe('chains', () => {
  it('rehires a former worker as a new relationship with a new Registration Number linked to the first', async () => {
    const w = await world();
    const first = await hire(w.t, { legalEntityId: w.first, name: 'Wagner', start: '2020-02-03' });
    await terminated(w, first, '2025-06-30');
    expect(await formerWorkers(w.t.ctx, { personIds: [first.personId, w.report.personId] })).toEqual([
      expect.objectContaining({ personId: first.personId, relationshipId: first.id, end: '2025-06-30' }),
    ]);
    const placed = await placementFacts(w.t, w.first);
    const drafted = await expectAuditEvent(w.t, { action: 'people.relationship.chained' }, () => draftSuccessor(w.t.ctx, {
      predecessorRelationshipId: first.id, successionKind: 'rehire', legalEntityId: w.first, kind: 'employee', start: day('2026-12-01'),
      contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: placed,
    }));
    expect(drafted.chain).toMatchObject({ predecessorRelationshipId: first.id, successionKind: 'rehire', recognisedServiceFrom: null, verdict: { verdict: 'ok' } });
    await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    const old = await facts(w.t.ctx, { relationshipId: first.id, date: day('2025-01-01') });
    const fresh = await facts(w.t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-12-01') });
    expect(fresh.registrationNumber).not.toBeNull();
    expect(fresh.registrationNumber).not.toBe(old.registrationNumber);
    const chain = await chainOf(w.t.ctx, { personId: first.personId });
    expect(chain.chapters.map(item => item.relationshipId)).toEqual([first.id, drafted.relationship.id]);
    expect(chain.chapters[1]!.predecessor).toEqual({ relationshipId: first.id, external: null, successionKind: 'rehire' });
    expect(chain.chapters[0]!.successor).toMatchObject({ relationshipId: drafted.relationship.id, successionKind: 'rehire' });
    // A predecessor has one successor, and its end stays while the successor is there.
    await expect(draftSuccessor(w.t.ctx, { predecessorRelationshipId: first.id, successionKind: 'rehire', legalEntityId: w.first, kind: 'employee', start: day('2027-01-04') }))
      .rejects.toMatchObject({ details: { rule: 'predecessor_has_successor' } });
    await expect(requestReinstatement(w.t.ctx, { relationshipId: first.id }, { expectedVersion: chain.chapters[0]!.version }))
      .rejects.toMatchObject({ details: { rule: 'has_successor' } });
  });

  it('converts an intern to an employee in the same Legal Entity', async () => {
    const w = await world();
    const intern = await hire(w.t, { legalEntityId: w.first, name: 'Iara', kind: 'intern', start: '2025-08-01' });
    await terminated(w, intern, '2026-10-31', 'end_of_term');
    const drafted = await draftSuccessor(w.t.ctx, {
      predecessorRelationshipId: intern.id, successionKind: 'conversion', legalEntityId: w.first, kind: 'employee', start: day('2026-11-01'),
      contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts: await placementFacts(w.t, w.first),
    });
    expect(drafted.findings.filter(finding => finding.group === 'chain')).toEqual([]);
    await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    const chain = await chainOf(w.t.ctx, { personId: intern.personId });
    expect(chain.chapters.map(item => [item.kind, item.predecessor?.successionKind ?? null])).toEqual([['intern', null], ['employee', 'conversion']]);
    await expect(draftSuccessor(w.t.ctx, {
      predecessorRelationshipId: w.report.id, successionKind: 'conversion', legalEntityId: w.first, kind: 'intern', start: day('2026-12-01'),
    })).rejects.toMatchObject({ details: { rule: 'predecessor_not_ended' } });
  });

  it('refuses a chain the pack blocks and stores the warning of one it warns about', async () => {
    const w = await world();
    const first = await hire(w.t, { legalEntityId: w.first, name: 'Paulo', start: '2021-03-01' });
    await terminated(w, first, '2026-06-30');
    const pack = genericPeopleRelationship.implementation;
    const finding = { code: 'test.quarantine', labelKey: 'huvela.test.chain.quarantine', params: { days: 90 } };
    const spy = vi.spyOn(pack, 'validateChain').mockReturnValue({ verdict: 'block', findings: [finding], used: [] });
    const input = {
      predecessorRelationshipId: first.id, successionKind: 'rehire' as const, legalEntityId: w.first, kind: 'employee' as const, start: day('2026-08-03'),
      contractTerms: { contractType: 'indefinite' as const }, facts: await placementFacts(w.t, w.first),
    };
    await expect(draftSuccessor(w.t.ctx, input)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'chain_blocked' }, params: { because: 'huvela.test.chain.quarantine' } });
    expect((await chainOf(w.t.ctx, { personId: first.personId })).chapters).toHaveLength(1);
    spy.mockReturnValue({ verdict: 'warn', findings: [finding], used: [] });
    const drafted = await draftSuccessor(w.t.ctx, input);
    expect(drafted.chain.verdict).toEqual({ verdict: 'warn', findings: [finding], used: [] });
    expect(drafted.findings).toContainEqual(expect.objectContaining({ severity: 'warning', group: 'chain', labelKey: 'huvela.test.chain.quarantine' }));
    const hireMovement = await movementDetail(w.t.ctx, { movementId: drafted.movementId });
    expect(hireMovement.review?.warnings).toContainEqual(finding);
    // At confirmation the pack is asked again.
    spy.mockClear();
    await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('changes the recognised service only through a chain Correction, with the old value in the trail', async () => {
    const w = await world();
    const first = await hire(w.t, { legalEntityId: w.first, name: 'Sara', start: '2019-01-07' });
    await terminated(w, first, '2026-01-31');
    const drafted = await draftSuccessor(w.t.ctx, {
      predecessorRelationshipId: first.id, successionKind: 'rehire', legalEntityId: w.first, kind: 'employee', start: day('2026-03-02'),
      contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(w.t, w.first),
    });
    await confirmRelationship(w.t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
    const successor = { id: drafted.relationship.id, personId: first.personId, legalEntityId: w.first };
    const chapter = await chapterOf(w.t, successor);
    await expect(correctChain(w.t.ctx, { relationshipId: successor.id, recognisedServiceFrom: day('2019-01-07'), reason: '' }, { expectedVersion: chapter.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    await expect(correctChain(w.t.ctx, { relationshipId: successor.id, recognisedServiceFrom: day('2019-01-07'), reason: 'Acordo' }, { expectedVersion: chapter.version + 5 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(w.t, { action: 'people.relationship.chain_corrected' }, () =>
      correctChain(w.t.ctx, { relationshipId: successor.id, recognisedServiceFrom: day('2019-01-07'), reason: 'Acordo de reconhecimento do tempo anterior' }, { expectedVersion: chapter.version }));
    expect((await chapterOf(w.t, successor)).recognisedServiceFrom).toBe('2019-01-07');
    const event = (await auditEventsOf(w.t)).filter(item => item.action === 'people.relationship.chain_corrected').at(-1)!;
    expect(JSON.stringify(event)).toContain('2019-01-07');
  });
});

async function transferFacts(w: World): Promise<Record<string, unknown>> {
  return {
    work_setting: { establishmentId: await testEstablishment(w.t, w.second), arrangement: 'on_site' },
    reporting_line: { mode: 'unit_head' },
    // Omitting the origin schedule lets Pay resolve the destination's default.
    base_pay: { amount: '3500.00', payUnit: 'monthly' },
  };
}

describe('a transfer between Legal Entities', () => {
  async function requested(w: World) {
    const chapter = await chapterOf(w.t, w.report);
    return transferToEntity(w.t.ctx, {
      relationshipId: w.report.id,
      destinationLegalEntityId: w.second,
      start: day('2026-12-01'),
      facts: await transferFacts(w),
    }, { expectedVersion: chapter.version });
  }

  it('applies the termination and the hire together, after both approvals, all or none', async () => {
    const w = await world();
    const before = await facts(w.t.ctx, { relationshipId: w.report.id, date: day('2026-11-14') });
    const view = await requested(w);
    expect(view).toMatchObject({ lastDay: '2026-11-30', start: '2026-12-01', approvalCaseId: expect.any(String) });
    expect(view.copied).toEqual(expect.arrayContaining(['assignment', 'contract_terms']));
    expect(view.copied).not.toContain('status');
    expect((await caseState(w.t.ctx, { caseId: view.approvalCaseId! }))!.state).toBe('pending');

    // One approval is not enough.
    await approve(w.approvers.first, view.approvalCaseId);
    expect(await statusOn(w.t, w.report.id, '2026-12-01')).toBe('active');
    const draft = await facts(w.t.ctx, { relationshipId: view.destinationRelationshipId, date: day('2026-12-01') });
    expect(draft.registrationNumber).toBeNull();

    // A refusal at the decision rolls both halves back.
    const spy = vi.spyOn(genericPeopleRelationship.implementation, 'validateChain').mockReturnValue({ verdict: 'block', findings: [{ code: 'test.block', labelKey: 'huvela.test.block' }], used: [] });
    await expect(approve(w.approvers.second, view.approvalCaseId)).rejects.toMatchObject({ details: { rule: 'chain_blocked' } });
    expect(await statusOn(w.t, w.report.id, '2026-12-01')).toBe('active');
    expect((await movementDetail(w.t.ctx, { movementId: view.terminationMovementId })).state).toBe('pending');
    spy.mockRestore();

    await approve(w.approvers.second, view.approvalCaseId);
    expect(await statusOn(w.t, w.report.id, '2026-11-30')).toBe('active');
    expect(await statusOn(w.t, w.report.id, '2026-12-01')).toBe('ended');
    const arrived = await facts(w.t.ctx, { relationshipId: view.destinationRelationshipId, date: day('2026-12-01') });
    // A new number from the destination's own series (the HR approver hired there holds 000001).
    expect(arrived.registrationNumber).toBe('000002');
    expect(arrived.groups.assignment).toMatchObject({ state: 'known', value: (before.groups.assignment as { value: unknown }).value });
    const destination = await chapterOf(w.t, { id: view.destinationRelationshipId, personId: w.report.personId, legalEntityId: w.second });
    expect(destination).toMatchObject({ recordState: 'confirmed', start: '2026-12-01', recognisedServiceFrom: '2024-01-02', predecessor: { relationshipId: w.report.id, successionKind: 'group_transfer' } });
    // The origin's end cannot be cancelled while the destination follows it.
    const termination = await movementDetail(w.t.ctx, { movementId: view.terminationMovementId });
    expect(termination.state).toBe('applied');
    await expect(cancelMovement(w.t.ctx, { movementId: view.terminationMovementId, reason: 'Desistência' }, { expectedVersion: termination.version }))
      .rejects.toMatchObject({ details: { rule: 'cancel_the_successor_first' } });
    expect((await chapterOf(w.t, w.report)).actions.cancelTermination).toBeNull();
  });

  it('cancels the destination draft when the transfer is rejected or withdrawn', async () => {
    const w = await world();
    const rejected = await requested(w);
    await approve(w.approvers.first, rejected.approvalCaseId, 'rejected');
    expect((await movementDetail(w.t.ctx, { movementId: rejected.terminationMovementId })).state).toBe('rejected');
    const chain = await chainOf(w.t.ctx, { personId: w.report.personId });
    expect(chain.chapters.find(item => item.relationshipId === rejected.destinationRelationshipId)?.recordState).toBe('cancelled');

    const withdrawn = await requested(w);
    const pending = await movementDetail(w.t.ctx, { movementId: withdrawn.terminationMovementId });
    await withdrawMovement(w.t.ctx, { movementId: withdrawn.terminationMovementId, reason: 'Mudança de planos' }, { expectedVersion: pending.version });
    expect((await movementDetail(w.t.ctx, { movementId: withdrawn.terminationMovementId })).state).toBe('withdrawn');
    expect((await chapterOf(w.t, { id: withdrawn.destinationRelationshipId, personId: w.report.personId, legalEntityId: w.second })).recordState).toBe('cancelled');
    expect(await statusOn(w.t, w.report.id, '2026-12-01')).toBe('active');
  });

  it('refuses a transfer to the same Legal Entity', async () => {
    const w = await world();
    const chapter = await chapterOf(w.t, w.report);
    await expect(transferToEntity(w.t.ctx, { relationshipId: w.report.id, destinationLegalEntityId: w.first, start: day('2026-12-01') }, { expectedVersion: chapter.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'same_legal_entity' } });
  });
});

describe('typed errors and versions', () => {
  it('refuses a bad last day, an unknown reason, a second ending, a reinstatement of an open relationship and a stale version', async () => {
    const w = await world();
    const chapter = await chapterOf(w.t, w.report);
    const relationshipId = w.report.id;
    await expect(requestTermination(w.t.ctx, { relationshipId, lastDay: day('2023-12-31'), reasonCode: 'resignation' }, { expectedVersion: chapter.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'last_day_before_start' } });
    await expect(requestTermination(w.t.ctx, { relationshipId, lastDay: day('2026-12-31'), reasonCode: 'lateral' }, { expectedVersion: chapter.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_reason' } });
    await expect(requestReinstatement(w.t.ctx, { relationshipId }, { expectedVersion: chapter.version }))
      .rejects.toMatchObject({ details: { rule: 'not_ended' } });
    await expect(requestTermination(w.t.ctx, { relationshipId, lastDay: day('2026-12-31'), reasonCode: 'resignation' }, { expectedVersion: chapter.version + 2 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const origin = await offboardingOrigin(w.t, w.report, '2026-12-31', 'resignation');
    const view = await requestTermination(w.t.ctx, { relationshipId, lastDay: day('2026-12-31'), reasonCode: 'resignation', origin }, { expectedVersion: chapter.version });
    await expect(requestTermination(w.t.ctx, { relationshipId, lastDay: day('2027-01-31'), reasonCode: 'resignation' }, { expectedVersion: view.relationshipVersion }))
      .rejects.toMatchObject({ details: { rule: 'ending_pending' } });
    // The manager may not end a report's relationship.
    await expect(requestTermination(w.manager.ctx, { relationshipId, lastDay: day('2026-12-31'), reasonCode: 'resignation' }, { expectedVersion: view.relationshipVersion }))
      .rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('access', () => {
  it('keeps an ended relationship in an HR Grant\'s population, marked ended, and out of the former manager\'s team', async () => {
    const w = await world();
    await terminated(w, w.report, '2026-10-31');
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    const hr = await w.t.asUser({ id: 'hr-viewer', name: 'HR viewer' }, { permissions: ['huvela.people.view'] });
    await grantFor(w.t, hr, { capabilities: ['huvela.people.view'], legalEntityIds: [w.first] });
    const chain = await chainOf(hr.ctx, { personId: w.report.personId });
    expect(chain).toMatchObject({ formerWorker: true, chapters: [expect.objectContaining({ relationshipId: w.report.id, end: '2026-10-31' })] });
    expect(chain.chapters[0]!.actions).toMatchObject({ reinstate: false, terminate: false, succeed: false });
    expect((await reportHistory(w.manager.ctx, { relationshipId: w.report.id })).chapters).toEqual([]);
  });

  it('shows the successor in another Legal Entity without revealing a predecessor outside the viewer\'s population', async () => {
    const w = await world();
    const view = await (async () => {
      const chapter = await chapterOf(w.t, w.report);
      return transferToEntity(w.t.ctx, {
        relationshipId: w.report.id, destinationLegalEntityId: w.second, start: day('2026-11-01'),
        facts: await transferFacts(w),
      }, { expectedVersion: chapter.version });
    })();
    await approve(w.approvers.first, view.approvalCaseId);
    await approve(w.approvers.second, view.approvalCaseId);
    const viewer = await w.t.asUser({ id: 'hr-second-only', name: 'HR second' }, { permissions: ['huvela.people.view'] });
    await grantFor(w.t, viewer, { capabilities: ['huvela.people.view'], legalEntityIds: [w.second] });
    const chain = await chainOf(viewer.ctx, { personId: w.report.personId });
    expect(chain.chapters.map(item => item.relationshipId)).toEqual([view.destinationRelationshipId]);
    expect(chain.chapters[0]!.predecessor).toBeNull();
    expect(JSON.stringify(chain)).not.toContain(w.report.id);
    expect(chain.formerWorker).toBe(false);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/people/persons/[personId]/chain',
  route: chainRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const hired = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'GET', params: { personId: hired.personId } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ chapters: [] }),
  population: {
    capability: 'huvela.people.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const hired = await hire(t, { legalEntityId: subject.legalEntityId });
      return { request: { method: 'GET', params: { personId: hired.personId } }, markers: [hired.id] };
    },
  },
  dataClasses: {
    capability: 'huvela.people.view',
    classes: ['employment'],
    fields: ['registrationNumber', 'recognisedServiceFrom', 'endings'],
    arrange: async (t, subject) => {
      const hired = await hire(t, { legalEntityId: subject.legalEntityId });
      return { request: { method: 'GET', params: { personId: hired.personId } } };
    },
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/people/relationships/[relationshipId]/termination',
  route: terminationRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const hired = await hire(t, { legalEntityId: legalEntityId! });
    return { method: 'POST', params: { relationshipId: hired.id }, body: { lastDay: '2026-12-31', reasonCode: 'resignation' } };
  },
});

describe('the demo', () => {
  it('seeds the terminated worker, a rehire chain with a new number, a completed group transfer and a future termination', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const loaded = await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'access', demo: accessDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons', 'org'], seed: relationshipsDemo.seed } },
        { module: 'people-management', demo: { dependsOn: ['people-relationships'], seed: managementDemo.seed } },
        { module: 'people-chains', demo: { dependsOn: ['people-management'], seed: chainsDemo.seed } },
      ],
    });
    if (loaded.status !== 'loaded') throw new Error(`the demo did not load: ${loaded.status}`);
    const bound = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
    await grantFor(t, t, { capabilities: HR });

    const terminatedWorker = bound.relationship(story.cases.terminated);
    const ended = await chainOf(t.ctx, { personId: terminatedWorker.personId });
    expect(ended.chapters.find(item => item.relationshipId === terminatedWorker.id)).toMatchObject({
      end: terminatedWorker.end, endings: [expect.objectContaining({ type: 'termination', state: 'applied', reasonCode: 'dismissal_without_cause' })],
    });

    const [firstHire, rehire] = story.cases.rehire.map(key => bound.relationship(key));
    const rehireChain = await chainOf(t.ctx, { personId: firstHire!.personId });
    const [before, after] = [rehireChain.chapters.find(item => item.relationshipId === firstHire!.id)!, rehireChain.chapters.find(item => item.relationshipId === rehire!.id)!];
    expect(after.predecessor).toMatchObject({ relationshipId: firstHire!.id, successionKind: 'rehire' });
    expect(after.registrationNumber).not.toBeNull();
    expect(after.registrationNumber).not.toBe(before.registrationNumber);

    const [origin, destination] = story.cases.groupTransfer.map(key => bound.relationship(key));
    const transferChain = await chainOf(t.ctx, { personId: origin!.personId });
    expect(transferChain.chapters.find(item => item.relationshipId === destination!.id)).toMatchObject({
      predecessor: { relationshipId: origin!.id, successionKind: 'group_transfer' }, recognisedServiceFrom: destination!.recognisedServiceFrom,
    });
    expect(transferChain.chapters.find(item => item.relationshipId === origin!.id)?.end).toBe(origin!.end);

    const leaving = bound.relationship(story.cases.futureTermination);
    const ahead = (await chainOf(t.ctx, { personId: leaving.personId })).chapters.find(item => item.relationshipId === leaving.id)!;
    expect(ahead).toMatchObject({ end: leaving.end, endings: [expect.objectContaining({ state: 'applied', reasonCode: 'resignation' })] });
    expect(ahead.actions.cancelTermination).not.toBeNull();
  }, 240_000);
});
