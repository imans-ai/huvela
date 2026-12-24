/**
 * Through the approvals entry point: a route condition tests equality on a string
 * fact (`code` and `text`), so a Desk Service's approval can branch on a chosen option; and "While
 * I am away": one Substitute for every Request Type for a period, who takes the approver's seats
 * inside the period and none outside it, never the approver's own requests; a report of the
 * approver refused as Substitute; the Substitute and the approver's own line manager told; typed
 * errors, audit events and the access cases of the page's read.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import {
  type CaseSubject, type RouteDefinition, caseTrail, checkRoute, decideCase, defineRequestType, endAway, myAway, openCase, pendingApprovals,
  registerRequestType, setAway, setSubstitute,
} from '../../../server/kernel/approvals';
import { type Id, newId } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { Duration } from '../../../server/kernel/quantities';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import awayRoute from '../../../server/api/huvela/ui/approvals/away/index.get';
import {
  TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, linkFor, seen,
  testLegalEntities, testSubjectKind,
} from '../../support';

const START = LocalDate.parse('2020-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const day = (offset: number) => LocalDate.addDays(TODAY, offset);
const LEAVE = 'approvals-test.away_leave';
const CLAIM = 'approvals-test.away_claim';
const DESK = 'approvals-test.desk_service';

const unregister: (() => void)[] = [];

beforeAll(() => {
  registerDefaults('access', accessDefaults);
});

afterEach(() => {
  while (unregister.length > 0) unregister.pop()!();
});

const LINE_MANAGER: RouteDefinition = {
  stages: [{ key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } }],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

function lineManagerTypes(): void {
  for (const key of [LEAVE, CLAIM]) {
    unregister.push(registerRequestType(defineRequestType({
      key,
      labelKey: `huvela.${key}`,
      subjectKind: testSubjectKind,
      facts: { days: 'number' },
      defaultRoute: LINE_MANAGER,
      async onResolved() {},
    })));
  }
}

interface Someone {
  readonly relationshipId: Id;
  readonly personId: Id;
}

interface World {
  readonly t: TestContext;
  readonly le1: Id;
  readonly chief: Someone;
  readonly boss: Someone;
  readonly manager: Someone;
  readonly peer: Someone;
  readonly report: Someone;
  readonly deepReport: Someone;
  readonly managerUser: TestContext;
  readonly peerUser: TestContext;
  readonly bossUser: TestContext;
  readonly chiefUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id | null): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions: ['huvela.approvals.decide'] });
  if (personId) await linkFor(t, user, personId);
  else await seen(user);
  return user;
}

/**
 * Clara is Bia's manager; Bia manages Mário (the approver who goes away) and Paula (his peer);
 * Rui reports to Mário and Lia to Rui. The test user is Rui, linked. An administrator holds the fallback.
 */
async function world(options: { clock?: ReturnType<typeof manualClock> } = {}): Promise<World> {
  const t = await createTestContext({ permissions: 'all', ...(options.clock ? { clock: options.clock } : {}) });
  await ensureDefaults(t.ctx);
  const [le1] = await testLegalEntities(t, 1);
  const chief = t.people.addRelationship({ name: 'Clara Chief', legalEntityId: le1!, start: START });
  const boss = t.people.addRelationship({ name: 'Bia Boss', legalEntityId: le1!, start: START, managerId: chief.relationshipId });
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le1!, start: START, managerId: boss.relationshipId });
  const peer = t.people.addRelationship({ name: 'Paula Peer', legalEntityId: le1!, start: START, managerId: boss.relationshipId });
  const report = t.people.addRelationship({ name: 'Rui Report', legalEntityId: le1!, start: START, managerId: manager.relationshipId });
  const deepReport = t.people.addRelationship({ name: 'Lia Deep', legalEntityId: le1!, start: START, managerId: report.relationshipId });
  await linkFor(t, t, report.personId);
  const managerUser = await userFor(t, 'manager', manager.personId);
  const peerUser = await userFor(t, 'peer', peer.personId);
  const bossUser = await userFor(t, 'boss', boss.personId);
  const chiefUser = await userFor(t, 'chief', chief.personId);
  const adminPerson = t.people.addRelationship({ name: 'Ana Admin', legalEntityId: le1!, start: START });
  const adminUser = await userFor(t, 'admin', adminPerson.personId);
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'administrator')!;
  await grantAccess(admin.ctx, { userId: adminUser.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  return { t, le1: le1!, chief, boss, manager, peer, report, deepReport, managerUser, peerUser, bossUser, chiefUser };
}

const subjectOf = (w: World, someone: Someone): CaseSubject =>
  ({ kind: testSubjectKind, id: newId(), personId: someone.personId, relationshipId: someone.relationshipId, legalEntityId: w.le1 });

async function open(w: World, requestType: string, input: { requester?: Someone; as?: TestContext; facts?: Record<string, string | number | null> } = {}): Promise<Id> {
  const result = await openCase((input.as ?? w.t).ctx, { requestType, subject: subjectOf(w, input.requester ?? w.report), revision: '1', facts: input.facts ?? { days: 2 } });
  if (result.status === 'not_coverable') throw new Error('expected a case');
  return result.caseId;
}

const pendingNames = async (w: World, caseId: Id) =>
  (await caseTrail(w.t.ctx, { caseId })).steps.filter(step => step.state === 'pending').map(step => step.approver.name);

describe('a condition on a string fact', () => {
  const route: RouteDefinition = {
    stages: [
      {
        key: 'letters',
        approvers: [{ kind: 'profile_holders', profile: 'administrator' }],
        quorum: { kind: 'any' },
        conditions: [{ fact: 'service', operator: 'eq', value: 'employment_letter' }, { fact: 'topic', operator: 'eq', value: 'Carta para o banco' }],
      },
      { key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, conditions: [{ fact: 'service', operator: 'ne', value: 'employment_letter' }] },
    ],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  };

  it('is accepted on code and text facts and routes by equality', async () => {
    expect(checkRoute(route, { facts: { service: 'code', topic: 'text' }, requiredStages: [] })).toEqual([]);
    unregister.push(registerRequestType(defineRequestType({ key: DESK, labelKey: 'huvela.approvals-test.desk', subjectKind: testSubjectKind, facts: { service: 'code', topic: 'text' }, defaultRoute: route, async onResolved() {} })));
    const w = await world();
    const letter = await open(w, DESK, { facts: { service: 'employment_letter', topic: 'Carta para o banco' } });
    expect(await pendingNames(w, letter)).toEqual(['Ana Admin']);
    const question = await open(w, DESK, { facts: { service: 'pay_question', topic: 'Carta para o banco' } });
    expect(await pendingNames(w, question)).toEqual(['Mário Manager']);
  });
});

describe('while I am away', () => {
  it('takes the approval seats of every Request Type inside the period, none outside it, and never the approver\'s own requests', async () => {
    lineManagerTypes();
    const clock = manualClock(TEST_NOW);
    const w = await world({ clock });
    const leave = await open(w, LEAVE);
    const claim = await open(w, CLAIM);
    const own = await open(w, LEAVE, { requester: w.manager, as: w.managerUser });

    const away = await setAway(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(2), to: day(4), reason: 'Férias' });
    expect(away).toMatchObject({ substituteName: 'Paula Peer', from: day(2), to: day(4), state: 'scheduled' });
    expect(await pendingApprovals(w.peerUser.ctx, {})).toEqual([]);
    await expect(decideCase(w.peerUser.ctx, { caseId: leave, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });

    clock.set(Instant.plus(TEST_NOW, Duration.hours(48)));
    expect((await myAway(w.managerUser.ctx, {})).away).toMatchObject({ id: away.id, state: 'in_force' });
    const waiting = await pendingApprovals(w.peerUser.ctx, {});
    expect(waiting.map(item => item.caseId).sort()).toEqual([leave, claim].sort());
    expect(waiting.map(item => item.caseId)).not.toContain(own);
    await expect(decideCase(w.peerUser.ctx, { caseId: own, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
    expect((await decideCase(w.peerUser.ctx, { caseId: leave, outcome: 'approved' })).state).toBe('approved');
    expect((await decideCase(w.bossUser.ctx, { caseId: own, outcome: 'approved' })).state).toBe('approved');

    clock.set(Instant.plus(TEST_NOW, Duration.hours(5 * 24)));
    expect(await pendingApprovals(w.peerUser.ctx, {})).toEqual([]);
    await expect(decideCase(w.peerUser.ctx, { caseId: claim, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
    expect((await myAway(w.managerUser.ctx, {})).away).toBeNull();
  });

  it('refuses a report of the approver, directly or further down the line', async () => {
    const w = await world();
    for (const someone of [w.report, w.deepReport]) {
      await expect(setAway(w.managerUser.ctx, { substitutePersonId: someone.personId, from: day(0), to: day(3) }))
        .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.substitute_is_report' } });
    }
    expect((await myAway(w.managerUser.ctx, {})).away).toBeNull();
    expect((await setAway(w.managerUser.ctx, { substitutePersonId: w.boss.personId, from: day(0), to: day(3) })).state).toBe('in_force');
  });

  it('tells the Substitute and the approver\'s own line manager, and nobody else', async () => {
    const w = await world();
    const away = await setAway(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(1), to: day(8) });
    const toPeer = (await myNotifications(w.peerUser.ctx, {})).items.filter(item => item.type === 'approvals.away_substitute');
    expect(toPeer).toHaveLength(1);
    expect(toPeer[0]!.params).toMatchObject({ approver: 'Mário Manager', startsOn: day(1), endsOn: day(8) });
    const toBoss = (await myNotifications(w.bossUser.ctx, {})).items.filter(item => item.type === 'approvals.away_manager');
    expect(toBoss).toHaveLength(1);
    expect(toBoss[0]!.params).toMatchObject({ approver: 'Mário Manager', substitute: 'Paula Peer', startsOn: day(1), endsOn: day(8) });
    expect((await myNotifications(w.chiefUser.ctx, {})).items.filter(item => item.type.startsWith('approvals.away'))).toEqual([]);
    expect((await myNotifications(w.bossUser.ctx, {})).items.filter(item => item.type === 'approvals.away_substitute')).toEqual([]);
    expect(away.id).toBeTruthy();
  });

  it('refuses with typed errors', async () => {
    const w = await world();
    const unlinked = await userFor(w.t, 'unlinked', null);
    await expect(setAway(unlinked.ctx, { substitutePersonId: w.peer.personId, from: day(0), to: day(1) })).rejects.toMatchObject({ details: { rule: 'approvals.not_linked' } });
    expect((await myAway(unlinked.ctx, {})).away).toBeNull();
    await expect(setAway(w.managerUser.ctx, { substitutePersonId: w.manager.personId, from: day(0), to: day(1) })).rejects.toMatchObject({ details: { rule: 'approvals.own_substitute' } });
    await expect(setAway(w.managerUser.ctx, { substitutePersonId: newId(), from: day(0), to: day(1) })).rejects.toMatchObject({ details: { rule: 'approvals.unknown_person' } });
    await expect(setAway(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(3), to: day(1) })).rejects.toMatchObject({ details: { rule: 'approvals.period' } });
    await expect(setAway(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(-5), to: day(-1) })).rejects.toMatchObject({ details: { rule: 'approvals.period_past' } });
    await expect(endAway(w.managerUser.ctx, {})).rejects.toMatchObject({ code: 'not_found' });
    const away = await setAway(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(0), to: day(3) });
    await expect(setAway(w.managerUser.ctx, { substitutePersonId: w.boss.personId, from: day(5), to: day(6) })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'approvals.away_already_set' } });
    await expect(endAway(w.managerUser.ctx, {}, { expectedVersion: away.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('records audit events when set and ended, and shows nothing once ended', async () => {
    const w = await world();
    const away = await expectAuditEvent(w.t, { action: 'approvals.approver_substitute.set' }, () =>
      setAway(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(0), to: day(3) }));
    expect((await myAway(w.managerUser.ctx, {})).away).toMatchObject({ id: away.id, substitutePersonId: w.peer.personId, state: 'in_force' });
    expect((await myAway(w.peerUser.ctx, {})).away).toBeNull();
    const ended = await endAway(w.managerUser.ctx, {}, { expectedVersion: away.version });
    expect(ended.state).toBe('ended');
    expect((await auditEventsOf(w.t)).map(event => event.action)).toContain('approvals.approver_substitute.ended');
    expect((await myAway(w.managerUser.ctx, {})).away).toBeNull();
    expect((await setAway(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(1), to: day(2) })).state).toBe('scheduled');
  });

  it('leaves Substitutes for some Request Types alone', async () => {
    lineManagerTypes();
    const w = await world();
    await setSubstitute(w.managerUser.ctx, { substitutePersonId: w.peer.personId, from: day(0), to: day(3), requestTypes: [LEAVE] });
    expect((await myAway(w.managerUser.ctx, {})).away).toBeNull();
    expect((await setAway(w.managerUser.ctx, { substitutePersonId: w.boss.personId, from: day(0), to: day(3) })).substituteName).toBe('Bia Boss');
  });
});

describe('access cases', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/approvals/away',
    route: awayRoute,
    arrange: async () => ({}),
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ away: null });
    },
    selfOnly: {
      capability: 'huvela.approvals.decide',
      expect: 'absent',
      arrange: async (t, subject) => {
        const stand = t.people.addRelationship({ name: 'Sara Stand-in', legalEntityId: subject.otherLegalEntityId, start: START });
        const away = await setSubstitute(t.ctx, { approverPersonId: subject.personId, substitutePersonId: stand.personId, from: day(0), to: day(3) });
        return { request: {}, markers: [away.id] };
      },
    },
  });
});
