/**
 * The approver rule "line manager of a relationship named in the facts" (ADR 0007), through the
 * approvals entry point: the approver is the line manager of the relationship a `relationship` fact
 * names (the Reviewing Manager), not the requester's nor the subject's; levels 1 and 2; an Acting
 * Manager as `people` answers it; no manager sends the stage to the fallback holder; excluded
 * persons, Substitutes and the self-approval ban apply as for every rule; a management change
 * before the decision re-resolves the step, and the decision re-checks the authority; typed errors
 * when the fact is missing, is not a relationship or is not declared as one.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import {
  type CaseSubject, type RequestTypeDefinition, type RouteDefinition, caseTrail, decideCase, defineRequestType, openCase, publishRouteVariant,
  registerRequestType, setSubstitute,
} from '../../../server/kernel/approvals';
import { defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { defineEventType, drainOutbox, publish } from '../../../server/kernel/outbox';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import {
  type TestContext, accessAdministrator, auditEventsOf, createTestContext, expectAuditEvent, linkFor, recordTestAuditEvent, seen, testLegalEntities,
  testSubjectKind,
} from '../../support';

const START = LocalDate.parse('2020-01-02');
const TODAY = LocalDate.parse('2026-11-14');
const day = (offset: number) => LocalDate.addDays(TODAY, offset);
const KEY = 'approvals-test.conclusion';

const unregister: (() => void)[] = [];

beforeAll(() => {
  registerDefaults('access', accessDefaults);
});

afterEach(() => {
  while (unregister.length > 0) unregister.pop()!();
});

const ofReviewingManager = (level = 1): RouteDefinition => ({
  stages: [{ key: 'second_level', approvers: [{ kind: 'line_manager_of_fact', fact: 'reviewingManager', level }], quorum: { kind: 'all' } }],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
});

function conclusionType(route: RouteDefinition = ofReviewingManager(), extra: Partial<RequestTypeDefinition> = {}) {
  const type = defineRequestType({
    key: KEY,
    labelKey: 'huvela.approvals-test.conclusion',
    subjectKind: testSubjectKind,
    facts: { reviewingManager: 'relationship', score: 'number' },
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
  readonly chief: Someone;
  readonly boss: Someone;
  readonly reviewer: Someone;
  readonly manager: Someone;
  readonly employee: Someone;
  readonly bossUser: TestContext;
  readonly managerUser: TestContext;
  readonly adminUser: TestContext;
}

async function userFor(t: TestContext, id: string, personId: Id | null, permissions: readonly `${string}.${string}.${string}`[] = ['huvela.approvals.decide']): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  if (personId) await linkFor(t, user, personId);
  else await seen(user);
  return user;
}

/**
 * Two reporting lines: the employee (the requester, linked to the test user) reports to Mário; the
 * Reviewing Manager, Rita, reports to Bia, who reports to Clara. An administrator holds the fallback.
 */
async function world(): Promise<World> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [le1] = await testLegalEntities(t, 1);
  const chief = t.people.addRelationship({ name: 'Clara Chief', legalEntityId: le1!, start: START });
  const boss = t.people.addRelationship({ name: 'Bia Boss', legalEntityId: le1!, start: START, managerId: chief.relationshipId });
  const reviewer = t.people.addRelationship({ name: 'Rita Reviewer', legalEntityId: le1!, start: START, managerId: boss.relationshipId });
  const manager = t.people.addRelationship({ name: 'Mário Manager', legalEntityId: le1!, start: START });
  const employee = t.people.addRelationship({ name: 'Eva Employee', legalEntityId: le1!, start: START, managerId: manager.relationshipId });
  await linkFor(t, t, employee.personId);
  const bossUser = await userFor(t, 'boss', boss.personId);
  const managerUser = await userFor(t, 'manager', manager.personId);
  const adminPerson = t.people.addRelationship({ name: 'Ana Admin', legalEntityId: le1!, start: START });
  const adminUser = await userFor(t, 'admin', adminPerson.personId, ['huvela.approvals.decide', 'huvela.approvals.manage']);
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'administrator')!;
  await grantAccess(admin.ctx, { userId: adminUser.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  return { t, le1: le1!, chief, boss, reviewer, manager, employee, bossUser, managerUser, adminUser };
}

const subjectFor = (w: World): CaseSubject =>
  ({ kind: testSubjectKind, id: newId(), personId: w.employee.personId, relationshipId: w.employee.relationshipId, legalEntityId: w.le1 });

async function open(w: World, input: { facts?: Record<string, string | number | null>; excludedPersons?: readonly Id[]; as?: TestContext; subject?: CaseSubject } = {}) {
  const result = await openCase((input.as ?? w.t).ctx, {
    requestType: KEY,
    subject: input.subject ?? subjectFor(w),
    revision: '1',
    facts: input.facts ?? { reviewingManager: w.reviewer.relationshipId },
    ...(input.excludedPersons ? { excludedPersons: input.excludedPersons } : {}),
  });
  if (result.status === 'not_coverable') throw new Error('expected a case');
  return result;
}

const pendingNames = async (user: TestContext, caseId: Id) =>
  (await caseTrail(user.ctx, { caseId })).steps.filter(step => step.state === 'pending').map(step => step.approver.name);

describe('the line manager of the relationship a fact names', () => {
  it('asks the Reviewing Manager\'s line manager, not the subject\'s nor the requester\'s, and lets them decide', async () => {
    conclusionType();
    const w = await world();
    const opened = await expectAuditEvent(w.t, { action: 'approvals.approval_case.opened' }, () => open(w));
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Bia Boss']);
    await expect(decideCase(w.managerUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
    expect((await decideCase(w.bossUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).state).toBe('approved');
  });

  it('reaches the manager at level 2', async () => {
    conclusionType(ofReviewingManager(2));
    const w = await world();
    const opened = await open(w);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Clara Chief']);
  });

  it('resolves an Acting Manager inside the appointment and not outside it', async () => {
    conclusionType();
    const w = await world();
    const acting = w.t.people.addRelationship({ name: 'Artur Acting', legalEntityId: w.le1, start: START });
    w.t.people.setActing(w.boss.relationshipId, acting.relationshipId, { from: day(-5), to: day(5) });
    expect(await pendingNames(w.t, (await open(w)).caseId)).toEqual(['Artur Acting']);
    w.t.people.setActing(w.boss.relationshipId, acting.relationshipId, { from: day(3), to: day(5) });
    expect(await pendingNames(w.t, (await open(w)).caseId)).toEqual(['Bia Boss']);
  });

  it('sends a named relationship that has no manager to the fallback holder', async () => {
    conclusionType();
    const w = await world();
    const opened = await open(w, { facts: { reviewingManager: w.chief.relationshipId } });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Ana Admin']);
  });
});

describe('the rules every approver rule follows', () => {
  it('never resolves an excluded person: the stage goes to the fallback holder', async () => {
    conclusionType();
    const w = await world();
    const opened = await open(w, { excludedPersons: [w.boss.personId] });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Ana Admin']);
    await expect(decideCase(w.bossUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
  });

  it('lets the approver\'s Substitute decide for them', async () => {
    conclusionType();
    const w = await world();
    const deputy = w.t.people.addRelationship({ name: 'Diana Deputy', legalEntityId: w.le1, start: START });
    const deputyUser = await userFor(w.t, 'deputy', deputy.personId);
    await setSubstitute(w.bossUser.ctx, { substitutePersonId: deputy.personId, from: day(-1), to: day(9) });
    const opened = await open(w);
    await decideCase(deputyUser.ctx, { caseId: opened.caseId, outcome: 'approved' });
    expect((await caseTrail(w.t.ctx, { caseId: opened.caseId })).decisions[0]).toMatchObject({ actedAs: 'substitute', onBehalfOf: { name: 'Bia Boss' } });
  });

  it('never lets the requester decide their own request, even when the rule resolves to them', async () => {
    conclusionType();
    const w = await world();
    const opened = await open(w, { as: w.bossUser });
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Ana Admin']);
    await expect(decideCase(w.bossUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
  });
});

describe('a management change before the decision', () => {
  const managementChangedByName = defineEventType('people.management.changed.v1', z.object({ effectiveDate: LocalDate.schema, relationshipIds: z.array(z.string()) }));
  const announce = defineCommand('approvals-test.announceOfFact', async (ctx, input: { effectiveDate: LocalDate; relationshipId: Id }) => {
    await recordTestAuditEvent(ctx);
    await publish(ctx, managementChangedByName, { subject: { kind: testSubjectKind, id: input.relationshipId }, data: { effectiveDate: input.effectiveDate, relationshipIds: [input.relationshipId] } });
  });

  it('re-resolves the step to the named relationship\'s new manager, and audits it', async () => {
    conclusionType();
    const w = await world();
    const opened = await open(w);
    const newBoss = w.t.people.addRelationship({ name: 'Nina New Manager', legalEntityId: w.le1, start: START });
    w.t.people.addRelationship({ relationshipId: w.reviewer.relationshipId, personId: w.reviewer.personId, legalEntityId: w.le1, start: START, managerId: newBoss.relationshipId });
    await announce(w.t.ctx, { effectiveDate: TODAY, relationshipId: w.reviewer.relationshipId });
    await drainOutbox(w.t.ctx);
    expect(await pendingNames(w.t, opened.caseId)).toEqual(['Nina New Manager']);
    expect((await auditEventsOf(w.t)).map(event => event.action)).toContain('approvals.approval_step.reresolved');
    await expect(decideCase(w.bossUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ details: { rule: 'approvals.not_an_approver' } });
  });

  it('refuses at decision an approver who no longer manages the named relationship, before any event arrives', async () => {
    conclusionType();
    const w = await world();
    const opened = await open(w);
    const newBoss = w.t.people.addRelationship({ name: 'Nina New Manager', legalEntityId: w.le1, start: START });
    w.t.people.addRelationship({ relationshipId: w.reviewer.relationshipId, personId: w.reviewer.personId, legalEntityId: w.le1, start: START, managerId: newBoss.relationshipId });
    await expect(decideCase(w.bossUser.ctx, { caseId: opened.caseId, outcome: 'approved' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'approvals.authority_lost' } });
  });
});

describe('typed errors', () => {
  it('refuses a Request Type whose rule reads a fact that is not a declared relationship fact', () => {
    expect(() => conclusionType({ ...ofReviewingManager(), stages: [{ key: 'second_level', approvers: [{ kind: 'line_manager_of_fact', fact: 'score', level: 1 }], quorum: { kind: 'all' } }] }))
      .toThrow(/relationship_fact/);
    expect(() => conclusionType({ ...ofReviewingManager(), fallback: { kind: 'line_manager_of_fact', fact: 'mentor', level: 1 } })).toThrow(/relationship_fact/);
  });

  it('refuses a case without the fact a rule reads, with a fact naming no relationship, and with a fact of the wrong type', async () => {
    conclusionType();
    const w = await world();
    await expect(open(w, { facts: {} })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.fact_required', issues: [{ path: ['facts.reviewingManager'] }] } });
    await expect(open(w, { facts: { reviewingManager: null } })).rejects.toMatchObject({ details: { rule: 'approvals.fact_required' } });
    await expect(open(w, { facts: { reviewingManager: newId() } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.fact_not_relationship' } });
    await expect(open(w, { facts: { reviewingManager: 42 } })).rejects.toMatchObject({ details: { rule: 'approvals.fact_type' } });
  });

  it('needs the fact only when a stage that reads it applies', async () => {
    conclusionType({
      stages: [
        { key: 'second_level', approvers: [{ kind: 'line_manager_of_fact', fact: 'reviewingManager', level: 1 }], quorum: { kind: 'all' }, conditions: [{ fact: 'reviewingManager', operator: 'present' }] },
        { key: 'manager', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' } },
      ],
      fallback: { kind: 'profile_holders', profile: 'administrator' },
    });
    const w = await world();
    expect(await pendingNames(w.t, (await open(w, { facts: {} })).caseId)).toEqual(['Mário Manager']);
    expect(await pendingNames(w.t, (await open(w)).caseId)).toEqual(['Bia Boss']);
  });

  it('refuses to publish a route variant whose rule reads a fact that is not a relationship', async () => {
    conclusionType();
    const w = await world();
    const definition: RouteDefinition = { ...ofReviewingManager(), stages: [{ key: 'second_level', approvers: [{ kind: 'line_manager_of_fact', fact: 'score', level: 1 }], quorum: { kind: 'all' } }] };
    await expect(publishRouteVariant(w.adminUser.ctx, { requestType: KEY, name: 'By score', definition }, { expectedVersion: 0 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'approvals.route.relationship_fact' } });
    expect(await publishRouteVariant(w.adminUser.ctx, { requestType: KEY, name: 'Two levels', definition: ofReviewingManager(2) }, { expectedVersion: 0 })).toMatchObject({ number: 1 });
  });
});
