/**
 * The approvals module through its entry point (ADR 0007): opening a case and deciding it through
 * two stages with the effect applied in the deciding transaction; a throwing effect rolling the
 * decision back; typed errors, audit events and a version conflict; immutable decisions and route
 * versions; the safety rules (nobody decides their own request, the sole-authority exception, the
 * fallback holder, a blocked stage); Substitutes; amendments; batches; who the line manager is
 * through the people port; scopes from typed facts and holders qualified by Data Class;
 * re-resolution after a management change (also future-dated) and a Grant change; due work; Route
 * Variants; the routes and their access cases; the demo seed.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { createProfile, grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import {
  type RequestTypeDefinition, type Resolution, type RouteDefinition, caseCounts, caseTrail, decideCase, defineRequestType, endSubstitute, listCases, listRoutes,
  listSubstitutes, myAway, openCase, pendingApprovals, previewRoute, publishRouteVariant, reassignStep, registerRequestType, registerRequiredStage, setSubstitute,
  reresolveWork, withdrawCase,
} from '../../../server/kernel/approvals';
import { demo } from '../../../server/kernel/approvals/demo';
import { approvalDecision, approvalRouteVersion } from '../../../server/kernel/approvals/schema';
import { createContext, defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { defineEventType, drainOutbox, publish } from '../../../server/kernel/outbox';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import trailRoute from '../../../server/api/huvela/ui/approvals/cases/[caseId].get';
import decideRoute from '../../../server/api/huvela/ui/approvals/cases/[caseId]/decide.post';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable,
  linkFor, recordTestAuditEvent, seen, testLegalEntities, testSubjectKind,
} from '../../support';

const START = LocalDate.parse('2020-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const day = (offset: number) => LocalDate.addDays(TODAY, offset);

const resolutions: Resolution[] = [];
let failEffect = false;
const unregister: (() => void)[] = [];

beforeAll(() => {
  registerDefaults('access', accessDefaults);
});

afterEach(() => {
  while (unregister.length > 0) unregister.pop()!();
  resolutions.length = 0;
  failEffect = false;
});

const MANAGER_THEN_HR: RouteDefinition = {
  stages: [
    { key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } },
    { key: 'hr', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' } },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

/** Registers a Request Type of the test area for one test; its effect records an audit event, or throws when told to. */
function leaveType(route: RouteDefinition = MANAGER_THEN_HR, extra: Partial<RequestTypeDefinition> = {}) {
  const type = defineRequestType({
    key: 'approvals-test.leave',
    labelKey: 'huvela.approvals-test.leave',
    subjectKind: testSubjectKind,
    facts: { days: 'number', origin: 'legal_entity', destination: 'legal_entity' },
    defaultRoute: route,
    async onResolved(ctx, resolution) {
      if (failEffect) throw new Error('The effect failed');
      resolutions.push(resolution);
      if (resolution.state === 'approved') await recordTestAuditEvent(ctx, 'test.leave.applied');
    },
    ...extra,
  });
  unregister.push(registerRequestType(type));
  return type;
}

interface World {
  readonly t: TestContext;
  readonly le1: Id;
  readonly le2: Id;
  readonly boss: { relationshipId: Id; personId: Id };
  readonly manager: { relationshipId: Id; personId: Id };
  readonly employee: { relationshipId: Id; personId: Id };
  readonly managerUser: TestContext;
  readonly hrUser: TestContext;
  readonly adminUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id | null, permissions: readonly `${string}.${string}.${string}`[] = ['huvela.approvals.decide']): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  if (personId) await linkFor(t, user, personId);
  else await seen(user);
  return user;
}

/** Gives a user a Grant of a default profile over some Legal Entities. */
async function grantProfile(t: TestContext, user: TestContext, key: string, legalEntityIds: readonly Id[] | null): Promise<void> {
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant across Legal Entities', reason: 'Test' });
}

/** An Organization with a boss, a manager and an employee (the requester, linked to the test user), an HR holder and an administrator. */
async function world(options: { clock?: ReturnType<typeof manualClock> } = {}): Promise<World> {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  const [le1, le2] = await testLegalEntities(t, 2);
  const boss = t.people.addRelationship({ name: 'Bia Boss', legalEntityId: le1!, start: START });
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le1!, start: START, managerId: boss.relationshipId });
  const employee = t.people.addRelationship({ name: 'Eva Employee', legalEntityId: le1!, start: START, managerId: manager.relationshipId });
  await linkFor(t, t, employee.personId);
  const managerUser = await userFor(t, 'manager', manager.personId);
  const hrPerson = t.people.addRelationship({ name: 'Helena HR', legalEntityId: le1!, start: START });
  const hrUser = await userFor(t, 'hr', hrPerson.personId);
  await grantProfile(t, hrUser, 'hr_generalist', [le1!]);
  const adminPerson = t.people.addRelationship({ name: 'Ana Admin', legalEntityId: le1!, start: START });
  const adminUser = await userFor(t, 'admin', adminPerson.personId, ['huvela.approvals.decide', 'huvela.approvals.manage']);
  await grantProfile(t, adminUser, 'administrator', null);
  return { t, le1: le1!, le2: le2!, boss, manager, employee, managerUser, hrUser, adminUser };
}

const subjectOf = (w: World, relationship: { relationshipId: Id; personId: Id } = w.employee) =>
  ({ kind: testSubjectKind, id: newId(), personId: relationship.personId, relationshipId: relationship.relationshipId, legalEntityId: w.le1 });

async function open(w: World, input: { revision?: string; facts?: Record<string, number | string | null>; subject?: ReturnType<typeof subjectOf>; as?: TestContext } = {}) {
  const result = await openCase((input.as ?? w.t).ctx, { requestType: 'approvals-test.leave', subject: input.subject ?? subjectOf(w), revision: input.revision ?? '1', facts: input.facts ?? { days: 3 } });
  if (result.status === 'not_coverable') throw new Error('expected a case');
  return result;
}

const trail = (user: TestContext, caseId: Id) => caseTrail(user.ctx, { caseId });
const pendingNames = async (user: TestContext, caseId: Id) =>
  (await trail(user, caseId)).steps.filter(step => step.state === 'pending').map(step => step.approver.name);

describe('opening and deciding a case', () => {
  it('opens a case, decides it through two stages and applies the effect in the deciding transaction', async () => {
    leaveType();
    const w = await world();
    const opened = await expectAuditEvent(w.t, { action: 'approvals.approval_case.opened', subject: { kind: 'approval_case' } }, () => open(w));
    expect(opened).toMatchObject({ status: 'opened', state: 'pending', round: 1, stageIndex: 0, blocked: false });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Mário Manager']);
    expect((await pendingApprovals(w.managerUser.ctx, {})).map(item => item.caseId)).toEqual([opened.caseId]);

    const first = await decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' }, { expectedVersion: opened.version });
    expect(first).toMatchObject({ state: 'pending', stageIndex: 1 });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Helena HR']);
    expect(resolutions).toEqual([]);

    const done = await expectAuditEvent(w.t, { action: 'approvals.approval_case.decided' }, () =>
      decideCase(w.hrUser.ctx, { caseId: opened.caseId, outcome: 'approved', comment: 'Fine' }, { expectedVersion: first.version }));
    expect(done).toMatchObject({ state: 'approved', stageIndex: null });
    expect(resolutions).toEqual([expect.objectContaining({ caseId: opened.caseId, state: 'approved', revision: '1', facts: { days: 3 } })]);
    const events = await auditEventsOf(w.t);
    const decided = events.filter(event => event.action === 'approvals.approval_case.decided').at(-1)!;
    const applied = events.find(event => event.action === 'test.leave.applied')!;
    expect(applied.correlationId).toBe(decided.correlationId);
    const view = await trail(w.t, opened.caseId);
    expect(view.decisions.map(item => [item.actor.name, item.outcome, item.actedAs, item.revision, item.superseded])).toEqual([
      ['Mário Manager', 'approved', 'approver', '1', false],
      ['Helena HR', 'approved', 'approver', '1', false],
    ]);
  });

  it('rolls the decision back when the effect throws', async () => {
    leaveType({ stages: [MANAGER_THEN_HR.stages[0]!], fallback: MANAGER_THEN_HR.fallback });
    const w = await world();
    const opened = await open(w);
    failEffect = true;
    await expect(decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toThrow('The effect failed');
    const view = await trail(w.t, opened.caseId);
    expect(view).toMatchObject({ state: 'pending', version: opened.version, decisions: [] });
    expect(view.steps.map(step => step.state)).toEqual(['pending']);
  });

  it('refuses with typed errors', async () => {
    leaveType();
    const w = await world();
    await expect(openCase(w.t.ctx, { requestType: 'approvals-test.nothing', subject: subjectOf(w), revision: '1' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.unknown_request_type' } });
    await expect(openCase(w.t.ctx, { requestType: 'approvals-test.leave', subject: subjectOf(w), revision: '1', facts: { colour: 'red' } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.unknown_fact' } });
    await expect(openCase(w.t.ctx, { requestType: 'approvals-test.leave', subject: subjectOf(w), revision: '1', members: [w.employee.relationshipId] })).rejects.toMatchObject({ details: { rule: 'approvals.members_not_batch' } });
    const opened = await open(w);
    await expect(decideCase(w.hrUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'approvals.not_an_approver' } });
    await expect(decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'rejected' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.comment_required' } });
    await decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'rejected', comment: 'Not now' });
    expect(resolutions.map(item => item.state)).toEqual(['rejected']);
    await expect(decideCase(w.hrUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'approvals.case_not_open' } });
    await expect(caseTrail(w.t.ctx, { caseId: newId() })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('answers a version conflict to a decision on a stale version', async () => {
    leaveType();
    const w = await world();
    const opened = await open(w);
    await expect(decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' }, { expectedVersion: opened.version - 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    const response = await w.managerUser.request(decideRoute, { method: 'POST', params: { caseId: opened.caseId }, body: { outcome: 'approved' }, headers: { 'if-match': `"${opened.version + 5}"` } });
    expect(response).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    const ok = await w.managerUser.request(decideRoute, { method: 'POST', params: { caseId: opened.caseId }, body: { outcome: 'approved' }, headers: { 'if-match': `"${opened.version}"` } });
    expect(ok).toMatchObject({ status: 200, body: { state: 'pending', stageIndex: 1 } });
  });

  it('keeps decisions and route versions immutable in the database', async () => {
    leaveType();
    const w = await world();
    const opened = await open(w);
    await decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' });
    await expectImmutable(w.t, approvalDecision);
    await expectImmutable(w.t, approvalRouteVersion);
    await expect(w.t.db.update(approvalDecision).set({ comment: 'changed' }).where(eq(approvalDecision.caseId, opened.caseId))).rejects.toThrow();
    await expect(w.t.db.update(approvalRouteVersion).set({ name: 'changed' })).rejects.toThrow();
  });

  it('lets the requester withdraw, and tells the area', async () => {
    leaveType();
    const w = await world();
    const opened = await open(w);
    await expect(withdrawCase(w.hrUser.ctx, { caseId: opened.caseId })).rejects.toMatchObject({ code: 'not_found' });
    const done = await expectAuditEvent(w.t, { action: 'approvals.approval_case.withdrawn' }, () => withdrawCase(w.t.ctx, { caseId: opened.caseId, reason: 'Plans changed' }, { expectedVersion: opened.version }));
    expect(done.state).toBe('withdrawn');
    expect(resolutions.map(item => item.state)).toEqual(['withdrawn']);
    expect(await pendingNames(w.t, opened.caseId)).toEqual([]);
  });
});

describe('nobody decides their own request', () => {
  it('sends a stage whose approver is the requester to the fallback holder', async () => {
    leaveType();
    const w = await world();
    // The manager asks about their own report: the line manager seat is the requester.
    const opened = await open(w, { as: w.managerUser });
    expect(await pendingNames(w.managerUser, opened.caseId)).toEqual(['Ana Admin']);
    expect((await trail(w.managerUser, opened.caseId)).steps[0]).toMatchObject({ seatKind: 'fallback', kind: 'fallback' });
  });

  it('records the sole-authority exception, with a statement, when the fallback holder is the requester alone', async () => {
    const w = await world();
    // Nobody manages the boss, and the fallback holder is the boss: the requester alone.
    leaveType({ stages: [{ key: 'owner', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } }], fallback: { kind: 'person', personId: w.boss.personId } });
    const bossUser = await userFor(w.t, 'boss', w.boss.personId);
    const opened = await open(w, { as: bossUser, subject: subjectOf(w, w.boss) });
    const view = await trail(bossUser, opened.caseId);
    expect(view.steps.map(step => [step.kind, step.approver.name])).toEqual([['sole_authority', 'Bia Boss']]);
    expect(view.viewer.decide).toMatchObject({ actedAs: 'sole_authority' });
    await expect(decideCase(bossUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.statement_required' } });
    await decideCase(bossUser.ctx, { caseId: opened.caseId, outcome: 'approved', statement: 'I am the only person with authority in this company.' });
    const decided = await trail(bossUser, opened.caseId);
    expect(decided.state).toBe('approved');
    expect(decided.decisions[0]).toMatchObject({ actedAs: 'sole_authority', comment: 'I am the only person with authority in this company.' });
  });

  it('blocks instead when the Request Type switches the exception off, until a manager of approvals reassigns the stage', async () => {
    const w = await world();
    leaveType({ stages: [{ key: 'owner', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } }], fallback: { kind: 'person', personId: w.boss.personId } }, { soleAuthority: false });
    const bossUser = await userFor(w.t, 'boss', w.boss.personId);
    const opened = await open(w, { as: bossUser, subject: subjectOf(w, w.boss) });
    expect(opened).toMatchObject({ blocked: true });
    expect((await listCases(w.adminUser.ctx, { state: 'blocked' })).items.map(item => item.id)).toEqual([opened.caseId]);
    await expect(reassignStep(w.adminUser.ctx, { caseId: opened.caseId, personId: w.boss.personId, reason: 'x' })).rejects.toMatchObject({ details: { rule: 'approvals.own_request' } });
    const reassigned = await expectAuditEvent(w.t, { action: 'approvals.approval_step.reassigned' }, () =>
      reassignStep(w.adminUser.ctx, { caseId: opened.caseId, personId: w.manager.personId, reason: 'The board asked the manager to decide' }));
    expect(reassigned.blocked).toBe(false);
    await decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' });
    expect(resolutions.map(item => item.state)).toEqual(['approved']);
  });
});

describe('previewing who would decide', () => {
  it('names the people each stage would ask today, after the exclusions, and says when nobody can decide', async () => {
    leaveType({ ...MANAGER_THEN_HR, fallback: { kind: 'profile_holders', profile: 'recruiter' } });
    const w = await world();
    const preview = await previewRoute(w.t.ctx, { requestType: 'approvals-test.leave', subject: subjectOf(w), facts: { days: 3 } });
    expect(preview).toMatchObject({ requestType: 'approvals-test.leave', routeName: null, asOf: '2026-11-14' });
    expect(preview.stages.map(stage => [stage.key, stage.decidedBy, stage.approvers.map(item => item.name)])).toEqual([
      ['manager', 'seats', ['Mário Manager']],
      ['hr', 'seats', ['Helena HR']],
    ]);
    const blocked = await previewRoute(w.t.ctx, { requestType: 'approvals-test.leave', subject: subjectOf(w, w.boss), facts: { days: 3 } });
    expect(blocked.stages[0]).toMatchObject({ key: 'manager', decidedBy: 'blocked', approvers: [] });
    expect((await listCases(w.adminUser.ctx, {})).items).toEqual([]);
    await expect(previewRoute(w.t.ctx, { requestType: 'approvals-test.nothing', subject: subjectOf(w) })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('gives each stage its quorum and marks the requester when a stage falls to their sole authority', async () => {
    const w = await world();
    leaveType({ ...MANAGER_THEN_HR, fallback: { kind: 'profile_holders', profile: 'recruiter' } });
    const preview = await previewRoute(w.t.ctx, { requestType: 'approvals-test.leave', subject: subjectOf(w), facts: { days: 3 } });
    expect(preview.stages.map(stage => stage.quorum)).toEqual(MANAGER_THEN_HR.stages.map(stage => stage.quorum));
    expect(preview.stages.flatMap(stage => stage.approvers).every(approver => approver.you === false)).toBe(true);

    leaveType({ stages: [{ key: 'owner', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } }], fallback: { kind: 'person', personId: w.boss.personId } });
    const bossUser = await userFor(w.t, 'boss', w.boss.personId);
    const alone = await previewRoute(bossUser.ctx, { requestType: 'approvals-test.leave', subject: subjectOf(w, w.boss) });
    expect(alone.stages).toEqual([expect.objectContaining({ key: 'owner', decidedBy: 'sole_authority', approvers: [{ personId: w.boss.personId, name: 'Bia Boss', you: true }] })]);
    expect((await listCases(w.adminUser.ctx, {})).items).toEqual([]);
  });
});

describe('cases by segment', () => {
  it('counts and lists open, blocked, overdue and closed-this-month cases, which never overlap', async () => {
    const clock = manualClock(Instant.minus(TEST_NOW, Duration.hours(20 * 24)));
    const w = await world({ clock });
    leaveType({
      stages: [{ key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, due: { amount: 2, unit: 'calendar_days' } }],
      fallback: { kind: 'profile_holders', profile: 'recruiter' },
    });
    const october = await open(w);
    await decideCase(w.managerUser.ctx, { caseId: october.caseId, outcome: 'rejected', comment: 'Not now' });
    clock.set(TEST_NOW);
    const late = await open(w);
    clock.set(Instant.plus(TEST_NOW, Duration.hours(72)));
    const fresh = await open(w);
    const decided = await open(w);
    await decideCase(w.managerUser.ctx, { caseId: decided.caseId, outcome: 'rejected', comment: 'Not now' });
    const blocked = await open(w, { subject: subjectOf(w, w.boss) });
    expect(blocked.blocked).toBe(true);

    const manage = w.adminUser.ctx;
    const ids = async (state: 'open' | 'blocked' | 'overdue' | 'closed_this_month') => (await listCases(manage, { state })).items.map(item => item.id);
    expect(await caseCounts(manage, {})).toEqual({ open: 1, blocked: 1, overdue: 1, closed_this_month: 1 });
    expect(await ids('open')).toEqual([fresh.caseId]);
    expect(await ids('blocked')).toEqual([blocked.caseId]);
    expect(await ids('overdue')).toEqual([late.caseId]);
    expect(await ids('closed_this_month')).toEqual([decided.caseId]);
    expect((await listCases(manage, { state: 'rejected' })).items.map(item => item.id).sort()).toEqual([october.caseId, decided.caseId].sort());

    const total = async (input: Parameters<typeof listCases>[1]) => (await listCases(manage, input)).total;
    expect(await total({ state: ['blocked', 'overdue'] })).toBe(2);
    expect(await total({ q: 'eva' })).toBe(5);
    expect(await total({ q: 'leave', state: ['open'] })).toBe(1);
    expect(await total({ q: 'nobody' })).toBe(0);
    expect(await total({ requestType: ['approvals.demo_expense'] })).toBe(0);
    expect(await total({ requestType: ['approvals-test.leave'], from: TODAY })).toBe(4);
    expect(await total({ to: TODAY })).toBe(2);
    expect(await listCases(manage, { pageSize: 2, page: 3 })).toMatchObject({ total: 5, page: 3, pageSize: 2, items: [{ id: october.caseId }] });
    expect((await listCases((await w.t.otherOrganization({ permissions: 'all' })).ctx, {})).total).toBe(0);
  });
});

describe('Substitutes', () => {
  it('decide for the approver inside their dated period and request types only', async () => {
    leaveType();
    const w = await world();
    const deputy = w.t.people.addRelationship({ name: 'Diana Deputy', legalEntityId: w.le1, start: START });
    const deputyUser = await userFor(w.t, 'deputy', deputy.personId);
    const opened = await open(w);
    const later = await setSubstitute(w.managerUser.ctx, { substitutePersonId: deputy.personId, from: day(2), to: day(9) });
    await expect(decideCase(deputyUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
    await endSubstitute(w.managerUser.ctx, { id: later.id }, { expectedVersion: later.version });
    await setSubstitute(w.managerUser.ctx, { substitutePersonId: deputy.personId, from: day(-1), to: day(9), requestTypes: ['approvals.demo_expense'] });
    await expect(decideCase(deputyUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
    await expectAuditEvent(w.t, { action: 'approvals.approver_substitute.set' }, () =>
      setSubstitute(w.managerUser.ctx, { substitutePersonId: deputy.personId, from: day(-1), to: day(9), requestTypes: ['approvals-test.leave'] }));
    expect((await pendingApprovals(deputyUser.ctx, {})).map(item => [item.caseId, item.onBehalfOf?.name])).toEqual([[opened.caseId, 'Mário Manager']]);
    await decideCase(deputyUser.ctx, { caseId: opened.caseId, outcome: 'approved' });
    expect((await trail(w.t, opened.caseId)).decisions[0]).toMatchObject({ actedAs: 'substitute', actor: { name: 'Diana Deputy' }, onBehalfOf: { name: 'Mário Manager' } });
    await expect(setSubstitute(w.managerUser.ctx, { substitutePersonId: w.manager.personId, from: day(0), to: day(1) })).rejects.toMatchObject({ details: { rule: 'approvals.own_substitute' } });
    await expect(setSubstitute(w.hrUser.ctx, { approverPersonId: w.manager.personId, substitutePersonId: deputy.personId, from: day(0), to: day(1) })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('are listed to the people involved and to a manager of approvals, by state, Request Type, name and period', async () => {
    const w = await world();
    const deputy = w.t.people.addRelationship({ name: 'Diana Deputy', legalEntityId: w.le1, start: START });
    const deputyUser = await userFor(w.t, 'deputy', deputy.personId);
    const ended = await setSubstitute(w.managerUser.ctx, { substitutePersonId: deputy.personId, from: day(2), to: day(9), reason: 'Férias de dezembro' });
    await endSubstitute(w.managerUser.ctx, { id: ended.id }, { expectedVersion: ended.version });
    const expense = await setSubstitute(w.managerUser.ctx, { substitutePersonId: deputy.personId, from: day(-1), to: day(9), requestTypes: ['approvals.demo_expense'] });
    const every = await setSubstitute(w.managerUser.ctx, { substitutePersonId: deputy.personId, from: day(20), to: day(30) });

    const ids = async (user: TestContext, input: Parameters<typeof listSubstitutes>[1] = {}) => (await listSubstitutes(user.ctx, input)).items.map(item => item.id);
    expect(await ids(w.managerUser)).toEqual([expense.id, ended.id, every.id]);
    expect(await ids(deputyUser)).toHaveLength(3);
    expect(await ids(w.adminUser)).toHaveLength(3);
    expect(await ids(w.hrUser)).toEqual([]);
    expect(await ids(w.managerUser, { state: ['in_force', 'scheduled'] })).toEqual([expense.id, every.id]);
    expect(await ids(w.managerUser, { requestType: ['approvals-test.leave'] })).toEqual([ended.id, every.id]);
    expect(await ids(w.managerUser, { q: 'dezembro' })).toEqual([ended.id]);
    expect(await ids(w.managerUser, { q: 'diana mario' })).toHaveLength(3);
    expect(await ids(w.managerUser, { from: day(10), to: day(19) })).toEqual([]);
    expect(await ids(w.managerUser, { from: day(25) })).toEqual([every.id]);
    expect(await listSubstitutes(w.managerUser.ctx, { pageSize: 1, page: 2 })).toMatchObject({ total: 3, page: 2, items: [{ id: ended.id }] });
    expect((await listSubstitutes((await w.t.otherOrganization({ permissions: 'all' })).ctx, {})).total).toBe(0);
  });
});

describe('amendments', () => {
  it('restarts the route on a material amendment and keeps earlier decisions as superseded', async () => {
    leaveType();
    const w = await world();
    const subject = subjectOf(w);
    const opened = await open(w, { subject });
    await decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' });
    expect(await open(w, { subject })).toMatchObject({ status: 'unchanged' });
    const restarted = await expectAuditEvent(w.t, { action: 'approvals.approval_case.restarted' }, () => open(w, { subject, revision: '2', facts: { days: 5 } }));
    expect(restarted).toMatchObject({ status: 'restarted', caseId: opened.caseId, round: 2, stageIndex: 0 });
    const view = await trail(w.t, opened.caseId);
    expect(view.decisions.map(item => [item.revision, item.superseded])).toEqual([['1', true]]);
    expect(view.steps.filter(step => step.state === 'pending').map(step => [step.round, step.approver.name])).toEqual([[2, 'Mário Manager']]);
  });
});

describe('batches', () => {
  const batchType = (w: World) => {
    const type = defineRequestType({
      key: 'approvals-test.batch',
      labelKey: 'huvela.approvals-test.batch',
      subjectKind: testSubjectKind,
      facts: {},
      batch: true,
      defaultRoute: { stages: [{ key: 'hr', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' } }], fallback: { kind: 'person', personId: w.boss.personId } },
      async onResolved(_ctx, resolution) {
        resolutions.push(resolution);
      },
    });
    unregister.push(registerRequestType(type));
    return type;
  };

  it('opens one case for a batch one holder covers, keeps decisions when members leave and restarts when one joins', async () => {
    const w = await world();
    batchType(w);
    const other = w.t.people.addRelationship({ name: 'Otto Other', legalEntityId: w.le1, start: START });
    const third = w.t.people.addRelationship({ name: 'Tina Third', legalEntityId: w.le1, start: START });
    const subject = { kind: testSubjectKind, id: newId(), legalEntityId: w.le1 };
    const opened = await openCase(w.t.ctx, { requestType: 'approvals-test.batch', subject, members: [w.employee.relationshipId, other.relationshipId], revision: '1' });
    expect(opened).toMatchObject({ status: 'opened' });
    if (opened.status === 'not_coverable') return;
    expect(await pendingNames(w.hrUser, opened.caseId)).toEqual(['Helena HR']);
    const removed = await openCase(w.t.ctx, { requestType: 'approvals-test.batch', subject, members: [w.employee.relationshipId], revision: '2' });
    expect(removed).toMatchObject({ status: 'amended', round: 1 });
    const added = await openCase(w.t.ctx, { requestType: 'approvals-test.batch', subject, members: [w.employee.relationshipId, third.relationshipId], revision: '3' });
    expect(added).toMatchObject({ status: 'restarted', round: 2 });
  });

  it('answers not coverable with two groups for a batch across two Legal Entities with no common holder, and opens nothing', async () => {
    const w = await world();
    batchType(w);
    const abroad = w.t.people.addRelationship({ name: 'Ines Abroad', legalEntityId: w.le2, start: START });
    const abroadHr = await userFor(w.t, 'hr-abroad', null);
    await grantProfile(w.t, abroadHr, 'hr_generalist', [w.le2]);
    const result = await openCase(w.t.ctx, {
      requestType: 'approvals-test.batch', subject: { kind: testSubjectKind, id: newId() }, members: [w.employee.relationshipId, abroad.relationshipId], revision: '1',
    });
    expect(result).toEqual({ status: 'not_coverable', groups: [[w.employee.relationshipId], [abroad.relationshipId]] });
    expect((await listCases(w.adminUser.ctx, {})).items).toEqual([]);
  });
});

describe('who the line manager is', () => {
  it('resolves an Acting Manager inside the appointment and not outside it', async () => {
    leaveType();
    const w = await world();
    const acting = w.t.people.addRelationship({ name: 'Artur Acting', legalEntityId: w.le1, start: START });
    w.t.people.setActing(w.manager.relationshipId, acting.relationshipId, { from: day(-5), to: day(5) });
    const inside = await open(w);
    expect(await pendingNames(w.t, inside.caseId)).toEqual(['Artur Acting']);
    w.t.people.setActing(w.manager.relationshipId, acting.relationshipId, { from: day(3), to: day(5) });
    const outside = await open(w);
    expect(await pendingNames(w.t, outside.caseId)).toEqual(['Mário Manager']);
  });

  it('never resolves a Contract Coordinator, and sends a relationship with no manager to the fallback holder', async () => {
    leaveType();
    const w = await world();
    const contractor = w.t.people.addRelationship({ name: 'Caio Contractor', legalEntityId: w.le1, start: START, contractCoordinatorId: w.manager.relationshipId });
    const opened = await open(w, { subject: subjectOf(w, contractor) });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Ana Admin']);
  });

  it('never resolves the line manager for a Request Type that excludes them', async () => {
    const w = await world();
    leaveType({ stages: [{ key: 'hr', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' } }], fallback: { kind: 'profile_holders', profile: 'administrator' } }, { excludeLineManager: true });
    await grantProfile(w.t, w.managerUser, 'hr_generalist', [w.le1]);
    const opened = await open(w);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Helena HR']);
  });
});

describe('scopes and Data Classes', () => {
  it('needs a holder of each of two typed-fact scopes with quorum all', async () => {
    const w = await world();
    leaveType({
      stages: [{
        key: 'both_hr',
        approvers: [{ kind: 'profile_holders', profile: 'hr_generalist', scopeFact: 'origin' }, { kind: 'profile_holders', profile: 'hr_generalist', scopeFact: 'destination' }],
        quorum: { kind: 'all' },
      }],
      fallback: { kind: 'profile_holders', profile: 'administrator' },
    });
    const abroadPerson = w.t.people.addRelationship({ name: 'Igor HR Abroad', legalEntityId: w.le2, start: START });
    const abroadHr = await userFor(w.t, 'hr-abroad', abroadPerson.personId);
    await grantProfile(w.t, abroadHr, 'hr_generalist', [w.le2]);
    const opened = await open(w, { facts: { origin: w.le1, destination: w.le2 } });
    expect((await pendingNames(w.t, opened.caseId)).sort()).toEqual(['Helena HR', 'Igor HR Abroad']);
    const first = await decideCase(w.hrUser.ctx, { caseId: opened.caseId, outcome: 'approved' });
    expect(first.state).toBe('pending');
    expect((await decideCase(abroadHr.ctx, { caseId: opened.caseId, outcome: 'approved' })).state).toBe('approved');
  });

  it('requires a holder qualified by a Data Class to carry it', async () => {
    const w = await world();
    const admin = await accessAdministrator(w.t);
    const withClass = await createProfile(admin.ctx, { name: 'Pay reviewers', capabilities: ['huvela.approvals.decide'], dataClasses: ['directory', 'compensation'] });
    const without = await createProfile(admin.ctx, { name: 'Pay reviewers without pay', capabilities: ['huvela.approvals.decide'], dataClasses: ['directory'] });
    leaveType({ stages: [{ key: 'pay', approvers: [{ kind: 'profile_holders', profile: withClass.key, dataClass: 'compensation' }], quorum: { kind: 'any' } }], fallback: { kind: 'profile_holders', profile: without.key, dataClass: 'compensation' } });
    const payPerson = w.t.people.addRelationship({ name: 'Paula Pay', legalEntityId: w.le1, start: START });
    const payUser = await userFor(w.t, 'pay', payPerson.personId);
    await grantAccess(admin.ctx, { userId: 'pay', profileId: withClass.id, legalEntityIds: [w.le1], reason: 'Test' });
    const opened = await open(w);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Paula Pay']);
    unregister.pop()!();
    leaveType({ stages: [{ key: 'pay', approvers: [{ kind: 'profile_holders', profile: without.key, dataClass: 'compensation' }], quorum: { kind: 'any' } }], fallback: { kind: 'profile_holders', profile: without.key, dataClass: 'compensation' } });
    await grantAccess(admin.ctx, { userId: 'pay', profileId: without.id, legalEntityIds: [w.le1], reason: 'Test' });
    expect(await open(w)).toMatchObject({ blocked: true });
    expect(payUser).toBeDefined();
  });
});

describe('re-resolution', () => {
  const managementChangedByName = defineEventType('people.management.changed.v1', z.object({ effectiveDate: LocalDate.schema, relationshipIds: z.array(z.string()) }));
  const announce = defineCommand('approvals-test.announce', async (ctx, input: { effectiveDate: LocalDate; relationshipId: Id }) => {
    await recordTestAuditEvent(ctx);
    await publish(ctx, managementChangedByName, { subject: { kind: testSubjectKind, id: input.relationshipId }, data: { effectiveDate: input.effectiveDate, relationshipIds: [input.relationshipId] } });
  });

  it('re-resolves the active steps when people.management.changed.v1 is published, and audits it', async () => {
    leaveType();
    const w = await world();
    const opened = await open(w);
    const newManager = w.t.people.addRelationship({ name: 'Nina New Manager', legalEntityId: w.le1, start: START });
    w.t.people.addRelationship({ relationshipId: w.employee.relationshipId, personId: w.employee.personId, legalEntityId: w.le1, start: START, managerId: newManager.relationshipId });
    await announce(w.t.ctx, { effectiveDate: TODAY, relationshipId: w.employee.relationshipId });
    await drainOutbox(w.t.ctx);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Nina New Manager']);
    expect((await auditEventsOf(w.t)).map(event => event.action)).toContain('approvals.approval_step.reresolved');
    await expect(decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
  });

  it('re-resolves a future-dated change by its own due work on the effective date, with no event that day', async () => {
    leaveType();
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const opened = await open(w);
    const newManager = w.t.people.addRelationship({ name: 'Nina New Manager', legalEntityId: w.le1, start: START });
    w.t.people.addRelationship({ relationshipId: w.employee.relationshipId, personId: w.employee.personId, legalEntityId: w.le1, start: START, managerId: newManager.relationshipId });
    await announce(w.t.ctx, { effectiveDate: day(3), relationshipId: w.employee.relationshipId });
    await drainOutbox(w.t.ctx);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Mário Manager']);
    const scheduled = () => w.t.db.select({ status: dueWork.status }).from(dueWork)
      .where(and(eq(dueWork.organizationId, w.t.organization.id), eq(dueWork.kind, reresolveWork.name)));
    expect(await scheduled()).toEqual([{ status: 'scheduled' }]);
    clock.set(Instant.plus(TEST_NOW, Duration.hours(72)));
    expect(await runDue(w.t.ctx, {})).toMatchObject({ willRetry: 0, gaveUp: 0 });
    expect(await scheduled()).toEqual([{ status: 'done' }]);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Nina New Manager']);
  });

  it('re-resolves holders of a profile when a Grant is given', async () => {
    leaveType({ stages: [MANAGER_THEN_HR.stages[1]!], fallback: MANAGER_THEN_HR.fallback });
    const w = await world();
    const opened = await open(w);
    const secondPerson = w.t.people.addRelationship({ name: 'Hugo HR', legalEntityId: w.le1, start: START });
    const second = await userFor(w.t, 'hr-2', secondPerson.personId);
    await grantProfile(w.t, second, 'hr_generalist', [w.le1]);
    await drainOutbox(w.t.ctx);
    expect((await pendingNames(w.t, opened.caseId)).sort()).toEqual(['Helena HR', 'Hugo HR']);
  });
});

describe('due work', () => {
  it('escalates an overdue stage by adding people, and expires a case still open', async () => {
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    leaveType({
      stages: [{ key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, due: { amount: 2, unit: 'calendar_days' }, escalation: { kind: 'line_manager', level: 2 } }],
      fallback: MANAGER_THEN_HR.fallback,
      expiry: { amount: 10, unit: 'calendar_days' },
    });
    const opened = await open(w);
    expect((await trail(w.t, opened.caseId)).steps.map(step => step.overdue)).toEqual([false]);
    clock.set(Instant.plus(TEST_NOW, Duration.hours(96)));
    // The trail says the stage is overdue from the day after its due date, before the escalation runs.
    expect((await trail(w.t, opened.caseId)).steps.map(step => [step.dueOn, step.overdue])).toEqual([[expect.any(String), true]]);
    expect(await runDue(w.t.ctx, {})).toMatchObject({ ran: 1, willRetry: 0, gaveUp: 0 });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Mário Manager', 'Bia Boss']);
    expect((await trail(w.t, opened.caseId)).state).toBe('pending');
    clock.set(Instant.plus(TEST_NOW, Duration.hours(288)));
    await runDue(w.t.ctx, {});
    expect((await trail(w.t, opened.caseId)).state).toBe('expired');
    expect(resolutions.map(item => item.state)).toEqual(['expired']);
  });
});

describe('Route Variants', () => {
  it('publishes immutable versions chosen by their conditions, and refuses a route that drops a stage a Country Pack requires', async () => {
    leaveType();
    const w = await world();
    const definition: RouteDefinition = {
      stages: [{ key: 'hr', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' } }],
      fallback: { kind: 'profile_holders', profile: 'administrator' },
    };
    const published = await expectAuditEvent(w.t, { action: 'approvals.approval_route_version.published' }, () =>
      publishRouteVariant(w.adminUser.ctx, { requestType: 'approvals-test.leave', key: 'long', name: 'Long leave', conditions: [{ fact: 'days', operator: 'gt', value: 10 }], definition }, { expectedVersion: 0 }));
    expect(published).toMatchObject({ number: 1 });
    const short = await open(w, { facts: { days: 2 } });
    const long = await open(w, { facts: { days: 20 } });
    expect(await pendingNames(w.t, short.caseId)).toEqual(['Mário Manager']);
    expect(await pendingNames(w.t, long.caseId)).toEqual(['Helena HR']);
    await expect(publishRouteVariant(w.adminUser.ctx, { requestType: 'approvals-test.leave', variant: 'long', name: 'Long leave', definition }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    await publishRouteVariant(w.adminUser.ctx, { requestType: 'approvals-test.leave', variant: 'long', name: 'Long leave', definition, retired: true }, { expectedVersion: 1 });
    expect(await pendingNames(w.t, (await open(w, { facts: { days: 20 } })).caseId)).toEqual(['Mário Manager']);
    expect(await pendingNames(w.t, long.caseId)).toEqual(['Helena HR']);
    const routes = (await listRoutes(w.adminUser.ctx, {})).find(item => item.key === 'approvals-test.leave')!;
    expect(routes.variants.map(item => [item.variant, item.version, item.versions.map(version => version.retired)])).toEqual([['long', 2, [true, false]]]);

    unregister.push(registerRequiredStage({ requestType: 'approvals-test.leave', pack: 'br', stage: { key: 'union', approvers: [{ kind: 'unit_head' }], quorum: { kind: 'any' }, requiredBy: 'br' } }));
    await expect(publishRouteVariant(w.adminUser.ctx, { requestType: 'approvals-test.leave', name: 'Without the union', definition }, { expectedVersion: 0 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.route.required_stage_missing' } });
  });
});

describe('access cases', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/approvals/cases/[caseId]',
    route: trailRoute,
    arrange: async (t) => {
      unregister.push(registerRequestType(defineRequestType({
        key: 'approvals-test.leave',
        labelKey: 'huvela.approvals-test.leave',
        subjectKind: testSubjectKind,
        facts: { days: 'number' },
        defaultRoute: MANAGER_THEN_HR,
        async onResolved() {},
      })));
      const [legalEntityId] = await testLegalEntities(t, 1);
      const relationship = t.people.addRelationship({ name: 'Arranged Subject', legalEntityId: legalEntityId!, start: START });
      const opened = await openCase(t.ctx, { requestType: 'approvals-test.leave', subject: { kind: testSubjectKind, id: newId(), personId: relationship.personId, relationshipId: relationship.relationshipId, legalEntityId }, revision: '1' });
      return { params: { caseId: opened.status === 'not_coverable' ? newId() : opened.caseId } };
    },
    population: {
      capability: 'huvela.approvals.decide',
      arrange: async (t, subject) => {
        unregister.push(registerRequestType(defineRequestType({
          key: 'approvals-test.leave',
          labelKey: 'huvela.approvals-test.leave',
          subjectKind: testSubjectKind,
          facts: { days: 'number' },
          defaultRoute: MANAGER_THEN_HR,
          async onResolved() {},
        })));
        const opened = await openCase(t.ctx, {
          requestType: 'approvals-test.leave',
          subject: { kind: testSubjectKind, id: newId(), personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
          revision: '1',
        });
        return { request: { params: { caseId: opened.status === 'not_coverable' ? newId() : opened.caseId } } };
      },
    },
  });
});

describe('the demo', () => {
  it('seeds a variant, cases in every state, a batch, a Substitute covering a manager\'s absence and the manager persona\'s away period', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const ctx = createContext({ host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    await loadDemo(ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'access', demo: accessDemo }, { module: 'approvals', demo }] });
    const admin = createContext({
      host: { session: t.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)],
    });
    const cases = (await listCases(admin, { pageSize: 100 })).items;
    expect(new Set(cases.map(item => item.state))).toEqual(new Set(['pending', 'approved', 'rejected', 'returned', 'withdrawn', 'expired']));
    expect(cases.filter(item => item.requestType === 'approvals.demo_batch')).toHaveLength(1);
    const routes = await listRoutes(admin, {});
    expect(routes.find(item => item.key === 'approvals.demo_expense')!.variants.map(item => item.variant).sort()).toEqual(['housing', 'large-claims', 'relocation']);
    // The route editor's variant: three versions, the stage the pack requires in each.
    const relocationRoute = routes.find(item => item.key === 'approvals.demo_expense')!.variants.find(item => item.variant === 'relocation')!;
    expect(relocationRoute.versions.map(version => [version.number, version.definition.stages.map(stage => [stage.key, stage.requiredBy ?? null])])).toEqual([
      [3, [['committee', null], ['manager', null], ['payroll', 'br']]],
      [2, [['manager', null], ['committee', null], ['payroll', 'br']]],
      [1, [['manager', null], ['payroll', 'br']]],
    ]);
    const counts = await caseCounts(admin, {});
    expect(counts.blocked).toBe(1);
    expect(counts.overdue).toBeGreaterThanOrEqual(2);
    expect(counts.open).toBeGreaterThan(0);
    expect(counts.closed_this_month).toBeGreaterThan(0);
    const personaCtx = async (key: string) => {
      const persona = await t.asUser({ id: `demo-persona:${key}`, name: key }, { permissions: ['huvela.approvals.decide'] });
      return createContext({ host: { session: persona.session, database: { driver: 'pglite', db: t.db }, storage: t.storage, jobs: t.jobs }, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
    };
    const manager = await personaCtx('manager');
    expect((await pendingApprovals(manager, {})).length).toBeGreaterThanOrEqual(1);
    expect((await myAway(manager, {})).away).toMatchObject({ state: 'scheduled' });
    expect(new Set((await pendingApprovals(await personaCtx('hr_generalist'), {})).map(item => item.requestType))).toEqual(new Set(['approvals.demo_batch', 'approvals.demo_expense']));
    const administrator = await pendingApprovals(await personaCtx('administrator'), {});
    expect(administrator.some(item => item.onBehalfOf !== null)).toBe(true);
    expect(administrator.some(item => item.kind === 'fallback')).toBe(true);

    // The stage track's case: three stages, a Substitute's decision, a quorum of 2 of 3 still open
    // and overdue, and the stage the Brazilian pack requires ahead.
    const relocation = cases.find(item => item.stageKey === 'committee')!;
    const view = await caseTrail(await personaCtx('administrator'), { caseId: relocation.id });
    expect(view.route.stages.map(stage => [stage.key, stage.quorum.kind, stage.requiredBy ?? null])).toEqual([['manager', 'all', null], ['committee', 'n', null], ['payroll', 'any', 'br']]);
    expect(view.stageIndex).toBe(1);
    expect(view.decisions.map(item => [item.actedAs, item.onBehalfOf !== null])).toEqual([['substitute', true], ['approver', false]]);
    const committee = view.steps.filter(step => step.stageIndex === 1);
    expect(committee.map(step => step.state).sort()).toEqual(['approved', 'pending', 'pending']);
    expect(committee.filter(step => step.state === 'pending').every(step => step.overdue)).toBe(true);
  });
});
