import { describe, expect, it } from 'vitest';
import { acceptSeat, assign, assignmentStatus, changeSession, enrol, enrolment, learningRequests, publishItemVersion, reconcileLearningRules, request, saveInstructor, saveItem, saveRequestCostThreshold, saveRule, scheduleSession, withdraw, withdrawAssignment } from '../../../server/areas/learning';
import { decideCase } from '../../../server/kernel/approvals';
import { defineAudience } from '../../../server/kernel/audience';
import { newId } from '../../../server/kernel/ids';
import { privacy } from '../../../server/areas/learning/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

const date = LocalDate.parse('2026-11-14');
registerProcessingDeclarations(privacy.map(declaration => ({ module: 'learning', declaration })));

async function setup() {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const start = LocalDate.addDays(date, -30);
  const manager = t.people.addRelationship({ name: 'Teresa Luz', start, legalEntityId: legalEntityId! });
  const worker = t.people.addRelationship({ name: 'Rui Luz', start, legalEntityId: legalEntityId!, managerId: manager.relationshipId });
  await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.view'], dataClasses: ['development'] });
  const draft = await saveItem(t.ctx, { code: 'quality', definition: { title: 'Quality', activities: [{ key: 'main', kind: 'link', required: true }] } });
  const published = await publishItemVersion(t.ctx, { itemId: draft.id });
  return { t, worker, manager, draft, published, target: { kind: 'item' as const, id: draft.id } };
}

describe('Learning delivery', () => {
  it('keeps independent reasons for the same training and versions withdrawals', async () => {
    const { t, worker, target } = await setup();
    const input = { relationshipId: worker.relationshipId, target, origin: 'administrator' as const, originRef: newId(), dueOn: date };
    const first = await expectAuditEvent(t, { action: 'learning.assignment.opened' }, () => assign(t.ctx, input));
    expect((await assign(t.ctx, input)).id).toBe(first.id);
    const second = await assign(t.ctx, { ...input, originRef: newId() });
    await expect(withdrawAssignment(t.ctx, { assignmentId: first.id }, { expectedVersion: 42 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(t, { action: 'learning.assignment.closed' }, () => withdrawAssignment(t.ctx, { assignmentId: first.id }, { expectedVersion: first.version }));
    expect(await assignmentStatus(t.ctx, { assignmentId: first.id })).toMatchObject([{ state: 'withdrawn' }]);
    expect(await assignmentStatus(t.ctx, { assignmentId: second.id })).toMatchObject([{ state: 'open' }]);
    await expect(assign(t.ctx, { ...input, target: { kind: 'item', id: newId() } })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('stores the effective cohort and lapses only the rule assignment when membership changes', async () => {
    const { t, worker, target } = await setup();
    const earlier = LocalDate.addDays(date, -5);
    const short = t.people.addRelationship({ name: 'Retired worker', start: LocalDate.addDays(date, -30), end: LocalDate.addDays(date, -1), legalEntityId: worker.legalEntityId });
    const { version } = await defineAudience(t.ctx, { owner: 'learning', definition: { groups: [], persons: [worker.personId, short.personId], exclusions: { groups: [], persons: [] } } });
    const { id } = await saveRule(t.ctx, { name: 'Quality induction', target, audienceVersionId: version, effectiveOn: earlier, dueDays: 3, keepInSync: true });
    expect(await assignmentStatus(t.ctx, { originRef: id })).toHaveLength(2);
    await reconcileLearningRules(t.ctx, { on: date });
    const rows = await assignmentStatus(t.ctx, { originRef: id });
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ relationshipId: worker.relationshipId, state: 'open', assignedOn: earlier, dueOn: LocalDate.addDays(date, -2) }),
      expect.objectContaining({ relationshipId: short.relationshipId, state: 'lapsed' }),
    ]));
  });

  it('enrols the requester only after an approval and without booking a seat', async () => {
    const { t, worker, manager, draft, published } = await setup();
    const learner = await t.asUser({ id: 'learner' }, { permissions: ['huvela.learning.request', 'huvela.learning.my_records'] });
    const approver = await t.asUser({ id: 'manager' }, { permissions: ['huvela.approvals.decide'] });
    await linkFor(t, learner, worker.personId);
    await linkFor(t, approver, manager.personId);
    await saveRequestCostThreshold(t.ctx, { currency: 'BRL', amount: '50' });
    const row = await request(learner.ctx, { relationshipId: worker.relationshipId, course: { kind: 'item', itemId: draft.id },
      amount: '20', currency: 'BRL', workingHours: true, justification: 'Complete induction' });
    expect(row).toMatchObject({ state: 'pending', enrolmentId: null });
    expect(row.caseId).not.toBeNull();
    await expectAuditEvent(t, { action: 'learning.request.resolved' }, () => decideCase(approver.ctx, { caseId: row.caseId!, outcome: 'approved' }));
    const [done] = await learningRequests(learner.ctx, { mine: true });
    expect(done).toMatchObject({ state: 'approved' });
    expect(await enrolment(learner.ctx, { enrolmentId: done!.enrolmentId!, lens: 'self' })).toMatchObject({ itemVersionId: published.id, state: 'enrolled', sessionId: null });
  });

  it('reserves the freed seat for the next waiter until the offer expires', async () => {
    const { t, worker, manager, draft, published } = await setup();
    const instructor = await saveInstructor(t.ctx, { personId: manager.personId, name: 'Teresa Luz', qualification: 'Operations' });
    const planned = await scheduleSession(t.ctx, { itemVersionId: published.id, legalEntityId: worker.legalEntityId,
      seats: 1, waitingList: true, instructorIds: [instructor.id], dates: [{ from: Instant.parse('2026-11-20T13:00:00Z'), to: Instant.parse('2026-11-20T15:00:00Z'), place: 'Training room', zone: TimeZone.parse('UTC') }] });
    const session = await changeSession(t.ctx, { ...planned.plan, sessionId: planned.id, state: 'open' });
    const first = await enrol(t.ctx, { relationshipId: worker.relationshipId, itemId: draft.id, sessionId: session.id });
    const waiter = await enrol(t.ctx, { relationshipId: manager.relationshipId, itemId: draft.id, sessionId: session.id });
    expect(waiter).toMatchObject({ state: 'waitlisted', offerUntil: null });
    await expect(acceptSeat(t.ctx, { enrolmentId: waiter.id, lens: 'staff' })).rejects.toMatchObject({ details: { rule: 'learning_seat_offer_unavailable' } });
    await withdraw(t.ctx, { enrolmentId: first.id });
    const offered = await enrolment(t.ctx, { enrolmentId: waiter.id });
    expect(offered).toMatchObject({ offerUntil: Instant.parse('2026-11-16T12:00:00Z'), state: 'waitlisted' });
    expect(await acceptSeat(t.ctx, { enrolmentId: waiter.id, lens: 'staff' }, { expectedVersion: offered.version })).toMatchObject({ state: 'enrolled', offerUntil: null });
  });
});
