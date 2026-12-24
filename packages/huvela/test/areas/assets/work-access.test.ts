import { afterEach, describe, expect, it, vi } from 'vitest';
import { accessQueue, activate, answerReview, confirmRemoval, decideAsOwner, ownerApprovalsDue, requestAccess, requestRemoval, reportRemovalFailed, reviewsDue, saveKit, saveWorkResource, workAccessOf } from '../../../server/areas/assets';
import { defaults } from '../../../server/areas/assets/defaults';
import { admissionExamPort } from '../../../server/areas/occupational-health';
import { journey, openJourney, publishTemplate, saveTemplateDraft } from '../../../server/areas/journeys';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { defaults as peopleDefaults } from '../../../server/areas/people/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { registerDefaults, ensureDefaults } from '../../../server/kernel/seeding';
import { runDue } from '../../../server/kernel/scheduler';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, testLegalEntities } from '../../support';
import mineRoute from '../../../server/api/huvela/ui/assets/work-access/mine.get';
import ofRoute from '../../../server/api/huvela/ui/assets/work-access/of.get';
import ownerApprovalsRoute from '../../../server/api/huvela/ui/assets/work-access/owner-approvals.get';
import queueRoute from '../../../server/api/huvela/ui/assets/work-access/queue.get';
import reviewsRoute from '../../../server/api/huvela/ui/assets/work-access/reviews.get';
import { placementFacts, placementStructure } from '../people/placement';

registerDefaults('access', accessDefaults);
if (peopleDefaults) registerDefaults('people', peopleDefaults);
if (defaults) registerDefaults('assets', defaults);
afterEach(() => vi.restoreAllMocks());
const day = LocalDate.parse('2025-02-03');
const capabilities = ['huvela.people.view', 'huvela.people.manage', 'huvela.assets.request', 'huvela.assets.configure', 'huvela.work_access.configure', 'huvela.work_access.view', 'huvela.work_access.fulfil', 'huvela.journeys.view', 'huvela.journeys.manage', 'huvela.journeys.configure'];

async function setup(t?: TestContext) {
  const clock = manualClock(TEST_NOW);
  t ??= await createTestContext({ permissions: 'all', clock });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  await ensureDefaults(t.ctx);
  const [entity] = await testLegalEntities(t, 1);
  await placementStructure(t);
  await grantFor(t, t, { capabilities });
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1993-03-08'), nationalities: ['PT'] } });
  const drafted = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: entity!, kind: 'employee', start: day, contractTerms: {}, facts: await placementFacts(t, entity!) });
  const worker = drafted.relationship;
  await confirmRelationship(t.ctx, { relationshipId: worker.id }, { expectedVersion: worker.version });
  const resource = await saveWorkResource(t.ctx, { kind: 'email', name: 'Corporate mail', levels: [{ code: 'standard', label: 'Standard' }], approval: 'none' });
  const input = { relationshipId: worker.id, workResourceId: resource.id, level: 'standard' };
  return { t, worker, input, clock };
}

describe('Work Access', () => {
  it('does not activate a confirmed employee when Hiring has not cleared them', async () => {
    vi.spyOn(admissionExamPort, 'examFor').mockResolvedValue('pending');
    const { t, input } = await setup();
    const row = await requestAccess(t.ctx, input);
    expect(row.state).toBe('approved');
    await expect(activate(t.ctx, { accessId: row.id, accountIdentifier: 'worker@example.test' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    expect((await accessQueue(t.ctx, {})).toGrant).toMatchObject([{ id: row.id, state: 'approved' }]);
  });

  it('leaves a failed manual removal open until an explicit confirmation', async () => {
    const exam = vi.spyOn(admissionExamPort, 'examFor').mockResolvedValue('fit');
    try {
      const { t, input } = await setup();
      const { id } = await requestAccess(t.ctx, input);
      await activate(t.ctx, { accessId: id, accountIdentifier: 'worker@example.test' });
      await requestRemoval(t.ctx, { accessId: id, reason: 'No longer needed' });
      await runDue(t.ctx);
      expect((await accessQueue(t.ctx, {})).removalsDue).toMatchObject([{ id, state: 'removal_requested', removalConfirmedAt: null }]);
      await reportRemovalFailed(t.ctx, { accessId: id, note: 'Waiting for confirmation' });
      expect((await accessQueue(t.ctx, {})).removalsFailed).toMatchObject([{ id, state: 'removal_failed', removalConfirmedAt: null }]);
      await confirmRemoval(t.ctx, { accessId: id });
      expect(await workAccessOf(t.ctx, { relationshipId: input.relationshipId, includeClosed: true })).toMatchObject([{ id, state: 'removed', removalConfirmedAt: expect.any(String) }]);
      expect((await auditEventsOf(t)).filter(event => event.action === 'assets.work_access.removed')).toHaveLength(1);
    }
    finally {
      exam.mockRestore();
    }
  });

  it('takes the resource owner’s approval and review, and escalates an unanswered review without removing access', async () => {
    const exam = vi.spyOn(admissionExamPort, 'examFor').mockResolvedValue('fit');
    try {
      const { t, worker, clock } = await setup();
      const owner = await createPerson(t.ctx, { civilIdentity: { legalName: 'Resource Owner', givenNames: 'Resource', familyNames: 'Owner', birthDate: day, nationalities: ['PT'] } });
      const ownerRelationship = await draftRelationship(t.ctx, { personId: owner.id, legalEntityId: worker.legalEntityId, kind: 'employee', start: day, contractTerms: {}, facts: await placementFacts(t, worker.legalEntityId) });
      await confirmRelationship(t.ctx, { relationshipId: ownerRelationship.relationship.id }, { expectedVersion: ownerRelationship.relationship.version });
      const reviewer = await t.asUser({ id: 'resource-owner' }, { permissions: ['huvela.work_access.review'] });
      await linkFor(t, reviewer, owner.id);
      const resource = await saveWorkResource(t.ctx, { kind: 'vpn', name: 'Remote access', levels: [{ code: 'standard', label: 'Standard' }], approval: 'resource_owner', reviewIntervalDays: 7, ownerPersonId: owner.id });
      const { id, state } = await requestAccess(t.ctx, { relationshipId: worker.id, workResourceId: resource.id, level: 'standard' });
      expect(state).toBe('requested');
      expect(await ownerApprovalsDue(reviewer.ctx, {})).toMatchObject([{ id, state: 'requested' }]);
      expect(await decideAsOwner(reviewer.ctx, { accessId: id, approve: true })).toMatchObject({ state: 'approved' });
      const ready = (await accessQueue(t.ctx, {})).toGrant.find(row => row.id === id)!;
      await expect(activate(t.ctx, { accessId: id, accountIdentifier: 'worker' }, { expectedVersion: ready.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
      await activate(t.ctx, { accessId: id, accountIdentifier: 'worker' }, { expectedVersion: ready.version });
      clock.advance(Duration.hours(7 * 24));
      await runDue(t.ctx);
      const [first] = await reviewsDue(reviewer.ctx, {});
      expect(first).toMatchObject({ accessId: id, overdue: false });
      await answerReview(reviewer.ctx, { reviewId: first!.id, answer: 'keep' }, { expectedVersion: first!.version });
      clock.advance(Duration.hours(7 * 24));
      await runDue(t.ctx);
      const [second] = await reviewsDue(reviewer.ctx, {});
      expect(second).toMatchObject({ accessId: id, overdue: false });
      expect(second!.id).not.toBe(first!.id);
      clock.advance(Duration.hours(14 * 24));
      await runDue(t.ctx);
      expect((await accessQueue(t.ctx, {})).reviewsOverdue).toMatchObject([{ accessId: id, overdue: true, escalated: true }]);
      expect(await workAccessOf(t.ctx, { relationshipId: worker.id })).toMatchObject([{ id, state: 'active' }]);
      expect((await auditEventsOf(t)).map(event => event.action)).toEqual(expect.arrayContaining(['assets.work_access.owner_approved', 'assets.work_access.active', 'assets.access_review.kept', 'assets.access_review.escalated']));
    }
    finally {
      exam.mockRestore();
    }
  });

  it('provides from a Kit and tracks removal to confirmation through real Journey actions', async () => {
    const exam = vi.spyOn(admissionExamPort, 'examFor').mockResolvedValue('fit');
    try {
      const { t, input } = await setup();
      await saveKit(t.ctx, { name: 'Work access Kit', lines: [{ kind: 'work_resource', workResourceId: input.workResourceId, level: input.level }] });
      const removeAt = Instant.parse('2026-11-30T14:00:00Z');
      async function open(kind: 'onboarding' | 'offboarding', action: string, params: Record<string, string>) {
        const reference = kind === 'onboarding' ? 'start_date' : 'last_day_worked';
        const draft = await saveTemplateDraft(t.ctx, {
          kind, name: `Work access: ${kind}`, selection: [], definition: {
            phases: [{ key: 'access', title: 'Access' }],
            items: [{ key: 'access', title: 'Access', phase: 'access', class: 'operational', required: true, owner: { kind: 'role', role: 'subject' }, due: { kind: 'reference', reference, offset: 0, unit: 'calendar', direction: 'after' }, dependsOn: [], conditions: [], completion: { kind: 'action', action, params } }],
          },
        });
        const published = await publishTemplate(t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
        const result = await openJourney(t.ctx, { kind, relationshipId: input.relationshipId, trigger: { kind: 'manual', ref: action }, referenceDates: { [reference]: day }, templateVersionId: published.current!.id });
        return async () => (await journey(t.ctx, { id: result.journeyId })).items[0]?.actionStatus;
      }
      const provide = await open('onboarding', 'assets.provide_work_access', {});
      expect(await provide()).toBe('open');
      const [line] = (await accessQueue(t.ctx, {})).toGrant;
      expect(line).toMatchObject({ workResourceId: input.workResourceId, state: 'approved' });
      await activate(t.ctx, { accessId: line!.id, accountIdentifier: 'worker' });
      expect(await provide()).toBe('done');
      const revoke = await open('offboarding', 'assets.revoke_work_access', { removeAt });
      expect(await revoke()).toBe('open');
      expect((await accessQueue(t.ctx, {})).removalsScheduled).toMatchObject([{ id: line!.id, removeAt }]);
      await confirmRemoval(t.ctx, { accessId: line!.id });
      expect(await revoke()).toBe('done');
    }
    finally {
      exam.mockRestore();
    }
  });
});

for (const [name, route] of [['mine', mineRoute], ['of', ofRoute], ['queue', queueRoute], ['reviews', reviewsRoute], ['owner-approvals', ownerApprovalsRoute]] as const) {
  describeAccessCases({
    name: `GET /api/huvela/ui/assets/work-access/${name}`,
    route,
    arrange: async (t) => {
      const { input } = await setup(t);
      await requestAccess(t.ctx, input);
      return name === 'of' ? { query: { relationshipId: input.relationshipId } } : {};
    },
    anotherOrganization: response => name === 'queue'
      ? expect(response.body).toMatchObject({ toGrant: [], awaitingApproval: [], removalsDue: [], reviewsOverdue: [] })
      : expect(response.body).toEqual([]),
  });
}
