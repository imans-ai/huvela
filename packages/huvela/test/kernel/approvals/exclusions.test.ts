/**
 * Excluded persons on an Approval Case, through the approvals entry point (ADR 0007): the persons
 * `openCase` names and those a Request Type computes from the subject and revision are never
 * resolved, never decide (not even as a Substitute, nor by reassignment) and are checked again at
 * decision; a change of who is excluded restarts the route; the sole-authority exception behaves as
 * before; a case about a run derives no exclusion from the run's members; the trail says that
 * persons were excluded, never who; an access request lists the cases a person is excluded from.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import {
  type CaseSubject, type RequestTypeDefinition, type RouteDefinition, caseTrail, decideCase, defineRequestType, openCase, pendingApprovals, reassignStep,
  registerRequestType, setSubstitute,
} from '../../../server/kernel/approvals';
import { privacy } from '../../../server/kernel/approvals/privacy';
import { defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import {
  type TestContext, accessAdministrator, createTestContext, expectAuditEvent, linkFor, seen, testLegalEntities, testSubjectKind,
} from '../../support';

const START = LocalDate.parse('2020-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const day = (offset: number) => LocalDate.addDays(TODAY, offset);

const unregister: (() => void)[] = [];

beforeAll(() => {
  registerDefaults('access', accessDefaults);
});

afterEach(() => {
  while (unregister.length > 0) unregister.pop()!();
});

const MANAGER: RouteDefinition = {
  stages: [{ key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } }],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

const HR: RouteDefinition = {
  stages: [{ key: 'hr', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' } }],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

const KEY = 'approvals-test.exclusion';

function exclusionType(route: RouteDefinition, extra: Partial<RequestTypeDefinition> = {}) {
  const type = defineRequestType({
    key: KEY,
    labelKey: 'huvela.approvals-test.exclusion',
    subjectKind: testSubjectKind,
    facts: {},
    defaultRoute: route,
    async onResolved() {},
    ...extra,
  });
  unregister.push(registerRequestType(type));
  return type;
}

interface Someone {
  readonly relationshipId: Id;
  readonly personId: Id;
}

interface World {
  readonly t: TestContext;
  readonly le1: Id;
  readonly boss: Someone;
  readonly manager: Someone;
  readonly employee: Someone;
  readonly hr: Someone;
  readonly deputy: Someone;
  readonly managerUser: TestContext;
  readonly hrUser: TestContext;
  readonly adminUser: TestContext;
  readonly deputyUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id | null, permissions: readonly `${string}.${string}.${string}`[] = ['huvela.approvals.decide']): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  if (personId) await linkFor(t, user, personId);
  else await seen(user);
  return user;
}

async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: readonly Id[] | null): Promise<void> {
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant across Legal Entities', reason: 'Test' });
}

/** A boss, a manager and an employee (the requester, linked to the test user), an HR holder, a deputy and an administrator. */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [le1] = await testLegalEntities(t, 1);
  const boss = t.people.addRelationship({ name: 'Bia Boss', legalEntityId: le1!, start: START });
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le1!, start: START, managerId: boss.relationshipId });
  const employee = t.people.addRelationship({ name: 'Eva Employee', legalEntityId: le1!, start: START, managerId: manager.relationshipId });
  await linkFor(t, t, employee.personId);
  const managerUser = await userFor(t, 'manager', manager.personId);
  const hr = t.people.addRelationship({ name: 'Helena HR', legalEntityId: le1!, start: START });
  const hrUser = await userFor(t, 'hr', hr.personId);
  await grantProfile(t, hrUser, 'hr_generalist', [le1!]);
  const deputy = t.people.addRelationship({ name: 'Diana Deputy', legalEntityId: le1!, start: START });
  const deputyUser = await userFor(t, 'deputy', deputy.personId);
  const adminPerson = t.people.addRelationship({ name: 'Ana Admin', legalEntityId: le1!, start: START });
  const adminUser = await userFor(t, 'admin', adminPerson.personId, ['huvela.approvals.decide', 'huvela.approvals.manage']);
  await grantProfile(t, adminUser, 'administrator', null);
  return { t, le1: le1!, boss, manager, employee, hr, deputy, managerUser, hrUser, adminUser, deputyUser };
}

const subjectFor = (w: World, someone: Someone = w.employee): CaseSubject =>
  ({ kind: testSubjectKind, id: newId(), personId: someone.personId, relationshipId: someone.relationshipId, legalEntityId: w.le1 });

async function open(w: World, input: { subject?: CaseSubject; revision?: string; excludedPersons?: readonly Id[]; as?: TestContext } = {}) {
  const result = await openCase((input.as ?? w.t).ctx, {
    requestType: KEY,
    subject: input.subject ?? subjectFor(w),
    revision: input.revision ?? '1',
    ...(input.excludedPersons ? { excludedPersons: input.excludedPersons } : {}),
  });
  if (result.status === 'not_coverable') throw new Error('expected a case');
  return result;
}

const pendingNames = async (user: TestContext, caseId: Id) =>
  (await caseTrail(user.ctx, { caseId })).steps.filter(step => step.state === 'pending').map(step => step.approver.name);

describe('excluded persons named when the case opens', () => {
  it('never resolves an excluded approver: the stage goes to the fallback holder, and the trail says persons were excluded but not who', async () => {
    exclusionType(MANAGER);
    const w = await world();
    const opened = await expectAuditEvent(w.t, { action: 'approvals.approval_case.opened' }, () => open(w, { excludedPersons: [w.manager.personId] }));
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Ana Admin']);
    const view = await caseTrail(w.t.ctx, { caseId: opened.caseId });
    expect(view.personsExcluded).toBe(true);
    expect(JSON.stringify(view)).not.toContain(w.manager.personId);
    await expect(decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });

    const plain = await open(w);
    expect((await caseTrail(w.t.ctx, { caseId: plain.caseId })).personsExcluded).toBe(false);
    expect(await pendingNames(w.t, plain.caseId)).toEqual(['Mário Manager']);
  });

  it('refuses a Substitute who is excluded, and keeps the excluded Substitute out of the decision panel', async () => {
    exclusionType(MANAGER);
    const w = await world();
    await setSubstitute(w.managerUser.ctx, { substitutePersonId: w.deputy.personId, from: day(-1), to: day(9) });
    const opened = await open(w, { excludedPersons: [w.deputy.personId] });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Mário Manager']);
    expect((await caseTrail(w.deputyUser.ctx, { caseId: opened.caseId })).viewer.decide).toBeNull();
    expect(await pendingApprovals(w.deputyUser.ctx, {})).toEqual([]);
    await expect(decideCase(w.deputyUser.ctx, { caseId: opened.caseId, outcome: 'approved' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'approvals.excluded_person' } });
    expect((await decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).state).toBe('approved');
  });

  it('refuses a reassignment to an excluded person', async () => {
    exclusionType(HR);
    const w = await world();
    const hrPeer = w.t.people.addRelationship({ name: 'Hugo HR', legalEntityId: w.le1, start: START });
    const opened = await open(w, { excludedPersons: [hrPeer.personId] });
    const step = (await caseTrail(w.t.ctx, { caseId: opened.caseId })).steps.find(item => item.state === 'pending')!;
    await expect(reassignStep(w.adminUser.ctx, { caseId: opened.caseId, stepId: step.id, personId: hrPeer.personId, reason: 'Helena is away' }, { expectedVersion: opened.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'approvals.excluded_person' } });
    await expect(reassignStep(w.adminUser.ctx, { caseId: opened.caseId, stepId: step.id, personId: w.employee.personId, reason: 'Helena is away' }, { expectedVersion: opened.version }))
      .rejects.toMatchObject({ details: { rule: 'approvals.own_request' } });
    const reassigned = await reassignStep(w.adminUser.ctx, { caseId: opened.caseId, stepId: step.id, personId: w.manager.personId, reason: 'Helena is away' }, { expectedVersion: opened.version });
    expect(reassigned.blocked).toBe(false);
  });

  it('restarts the route when a new revision changes who is excluded, and keeps the exclusion through the new round', async () => {
    exclusionType(MANAGER);
    const w = await world();
    const subject = subjectFor(w);
    const opened = await open(w, { subject });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Mário Manager']);
    expect(await open(w, { subject })).toMatchObject({ status: 'unchanged' });
    const restarted = await expectAuditEvent(w.t, { action: 'approvals.approval_case.restarted' }, () => open(w, { subject, excludedPersons: [w.manager.personId] }));
    expect(restarted).toMatchObject({ status: 'restarted', round: 2 });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Ana Admin']);
    expect(await open(w, { subject, excludedPersons: [w.manager.personId] })).toMatchObject({ status: 'unchanged' });
  });
});

describe('excluded persons a Request Type computes', () => {
  it('asks the Request Type with the subject and revision, and applies what it answers', async () => {
    const asked: { subject: CaseSubject; revision: string }[] = [];
    let preparers: Id[] = [];
    exclusionType(HR, {
      excludedPersons: (_ctx, input) => {
        asked.push(input);
        return preparers;
      },
    });
    const w = await world();
    preparers = [w.hr.personId];
    const subject = subjectFor(w);
    const opened = await open(w, { subject, revision: 'r7' });
    expect(asked[0]).toMatchObject({ subject: { id: subject.id }, revision: 'r7' });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Ana Admin']);
    expect((await caseTrail(w.t.ctx, { caseId: opened.caseId })).personsExcluded).toBe(true);
  });

  it('refuses at decision a person excluded after their step was resolved, and their Substitute too', async () => {
    let preparers: Id[] = [];
    exclusionType(MANAGER, { excludedPersons: async () => preparers });
    const w = await world();
    await setSubstitute(w.managerUser.ctx, { substitutePersonId: w.deputy.personId, from: day(-1), to: day(9) });
    const opened = await open(w);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Mário Manager']);
    expect((await caseTrail(w.deputyUser.ctx, { caseId: opened.caseId })).viewer.decide).toMatchObject({ actedAs: 'substitute' });

    preparers = [w.manager.personId];
    expect((await caseTrail(w.managerUser.ctx, { caseId: opened.caseId })).viewer.decide).toBeNull();
    expect((await caseTrail(w.deputyUser.ctx, { caseId: opened.caseId })).viewer.decide).toBeNull();
    await expect(decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'approvals.excluded_person' } });
    await expect(decideCase(w.deputyUser.ctx, { caseId: opened.caseId, outcome: 'approved' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'approvals.excluded_person' } });
    const view = await caseTrail(w.t.ctx, { caseId: opened.caseId });
    expect(view).toMatchObject({ state: 'pending', decisions: [], personsExcluded: true });
  });
});

describe('the sole-authority exception', () => {
  it('still applies when the requester alone holds the fallback, even when the requester is also named as excluded', async () => {
    const w = await world();
    exclusionType({ stages: MANAGER.stages, fallback: { kind: 'person', personId: w.boss.personId } });
    const bossUser = await userFor(w.t, 'boss', w.boss.personId);
    const opened = await open(w, { as: bossUser, subject: subjectFor(w, w.boss), excludedPersons: [w.boss.personId] });
    const view = await caseTrail(bossUser.ctx, { caseId: opened.caseId });
    expect(view.steps.map(step => [step.kind, step.approver.name])).toEqual([['sole_authority', 'Bia Boss']]);
    expect(view.viewer.decide).toMatchObject({ actedAs: 'sole_authority' });
    await decideCase(bossUser.ctx, { caseId: opened.caseId, outcome: 'approved', statement: 'I am the only person with authority in this company.' });
    expect((await caseTrail(bossUser.ctx, { caseId: opened.caseId })).decisions[0]).toMatchObject({ actedAs: 'sole_authority' });
  });

  it('does not apply when the fallback holders are the requester and another, excluded, person: the stage blocks as before', async () => {
    const w = await world();
    exclusionType({ stages: HR.stages, fallback: { kind: 'profile_holders', profile: 'hr_generalist' } });
    const peer = w.t.people.addRelationship({ name: 'Hugo HR', legalEntityId: w.le1, start: START });
    const peerUser = await userFor(w.t, 'hr-2', peer.personId);
    await grantProfile(w.t, peerUser, 'hr_generalist', [w.le1]);
    const opened = await open(w, { as: w.hrUser, excludedPersons: [peer.personId] });
    expect(opened.blocked).toBe(true);
    expect(await pendingNames(w.hrUser, opened.caseId)).toEqual([]);
  });
});

describe('a case about a run', () => {
  it('derives no exclusion from the people the run covers: only the preparers it names are excluded', async () => {
    const w = await world();
    // A payroll run's case names only its Legal Entity: the employee is covered by the run but not its subject.
    exclusionType({
      stages: [{ key: 'approve', approvers: [{ kind: 'person', personId: w.employee.personId }, { kind: 'person', personId: w.hr.personId }], quorum: { kind: 'any' } }],
      fallback: { kind: 'profile_holders', profile: 'administrator' },
    });
    const run: CaseSubject = { kind: testSubjectKind, id: newId(), legalEntityId: w.le1 };
    const opened = await open(w, { as: w.managerUser, subject: run, excludedPersons: [w.hr.personId] });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Eva Employee']);
  });
});

describe('an access request', () => {
  it('lists the cases a person is excluded from', async () => {
    exclusionType(MANAGER);
    const w = await world();
    const opened = await open(w, { excludedPersons: [w.deputy.personId] });
    await open(w);
    const exportOf = defineQuery('test.approvalsExport', async (ctx, input: { personId: Id }) => privacy[0].export(ctx, input.personId));
    const exported = await exportOf(w.t.ctx, { personId: w.deputy.personId }) as { excludedFrom: { id: Id }[] };
    expect(exported.excludedFrom.map(item => item.id)).toEqual([opened.caseId]);
  });
});
