import { expect, it } from 'vitest';
import { closeReview, confirmNomination, decideMembership, declarePlan, exportPlans, myProposals, nominate, plan, planReview, plannerProposals, plans, pools, reactToMovement, resolveProposal,
  proposeMembership, proposePlan, recordExitRisk, reviews, riskClock, riskKind, retirePlan, savePool, talentCard } from '../../../server/areas/succession';
import { saveJob, saveUnit } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { defaults as successionDefaults } from '../../../server/areas/succession/plans/defaults';
import { privacy } from '../../../server/areas/succession/privacy';
import manageRoute from '../../../server/api/huvela/ui/succession/manage.post';
import plannerRoute from '../../../server/api/huvela/ui/succession/planner.get';
import { accessLog } from '../../../server/kernel/audit/schema';
import { and, eq } from 'drizzle-orm';
import { register } from '../../../server/composition/succession';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { approveDisposal, clockedItemOf, executeDisposal, proposeDisposal, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { defineCommand } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { mergeRepoints } from '../../../server/kernel/people-port';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { type AccessSubject, type TestContext, accessAdministrator, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, testLegalEntities } from '../../support';
import { createProfile, openBreakGlass } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';

register();
registerDefaults('access', accessDefaults);
registerDefaults('org', orgDefaults);
registerDefaults('succession', successionDefaults);
registerProcessingDeclarations(privacy.map(declaration => ({ declaration, module: 'succession' })));

const capabilities = ['huvela.succession.manage', 'huvela.talent.manage', 'huvela.succession.read', 'huvela.talent.read'];

it('requires both codes on one Grant and hides a post from its incumbent', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const on = LocalDate.parse('2026-11-14');
  const unit = await saveUnit(t.ctx, { name: 'Workshop', code: 'WORKSHOP', typeCode: 'department', legalEntityId: legalEntityId!, validFrom: on });
  const job = await saveJob(t.ctx, { code: 'LEAD', title: 'Workshop lead', validFrom: on });
  await grantFor(t, t, { capabilities, dataClasses: ['talent'] });
  const post = { kind: 'job_in_unit', jobId: job.id, unitId: unit.id } as const;
  const result = await expectAuditEvent(t, { action: 'succession.plan.declared' }, () => declarePlan(t.ctx, {
    post, criteria: ['impact'], rationale: 'Continuity of workshop operations',
  }));
  expect(await plan(t.ctx, { planId: result.id })).toMatchObject({ id: result.id, state: 'active' });

  const reader = await t.asUser({ id: 'calibrator' }, { permissions: 'all' });
  await grantFor(t, reader, { capabilities: ['huvela.talent.read'], dataClasses: ['talent'] });
  expect(await plans(reader.ctx, {})).toEqual([]);
  await grantFor(t, reader, { capabilities: ['huvela.succession.read'], dataClasses: ['talent'] });
  expect(await plans(reader.ctx, {})).toEqual([]);

  const holder = t.people.addRelationship({ name: 'Workshop Lead', legalEntityId: legalEntityId!, unitIds: [unit.id], jobId: job.id, start: on });
  await linkFor(t, reader, holder.personId);
  await grantFor(t, reader, { capabilities, dataClasses: ['talent'] });
  expect(await plan(reader.ctx, { planId: result.id })).toBeNull();

  const admin = await accessAdministrator(t);
  const profile = await createProfile(admin.ctx, { name: 'Emergency planner', capabilities, dataClasses: ['talent'] });
  const emergency = await t.asUser({ id: 'emergency' }, { permissions: 'all' });
  await openBreakGlass(emergency.ctx, { reason: 'Investigate access during incident', profileId: profile.id });
  expect(await plans(emergency.ctx, {})).toEqual([]);

  const head = t.people.addRelationship({ name: 'Workshop Head', legalEntityId: legalEntityId!, unitIds: [unit.id], start: on });
  t.people.setUnitHead(unit.id, head.relationshipId);
  const manager = await t.asUser({ id: 'manager' }, { permissions: 'all' });
  await linkFor(t, manager, head.personId);
  const proposal = await proposePlan(manager.ctx, { post, criteria: ['impact'], rationale: 'A proposal only' });
  expect(await myProposals(manager.ctx, {})).toEqual([{ id: proposal.id, kind: 'plan', state: 'proposed', version: 1 }]);
  expect(await plans(manager.ctx, {})).toEqual([]);
  expect(await plans(t.ctx, {})).toHaveLength(1);
  expect(await plannerProposals(manager.ctx, {})).toEqual([]);
  expect(await plannerProposals(t.ctx, {})).toMatchObject([{ id: proposal.id, submission: { kind: 'plan' } }]);
  await expect(resolveProposal(t.ctx, { proposalId: proposal.id, decision: 'decline' }, { expectedVersion: 99 })).rejects.toMatchObject({ code: 'version_conflict' });
  await resolveProposal(t.ctx, { proposalId: proposal.id, decision: 'decline' });
  expect(await myProposals(manager.ctx, {})).toMatchObject([{ state: 'declined', version: 2 }]);

  const nominee = t.people.addRelationship({ name: 'Workshop Technician', legalEntityId: legalEntityId!, unitIds: [unit.id], start: on });
  const nomination = await nominate(t.ctx, { planId: result.id, relationshipId: nominee.relationshipId, readiness: 'ready_now', justification: 'Trained in workshop operations' });
  await expect(confirmNomination(t.ctx, { nominationId: nomination.id })).rejects.toMatchObject({ details: { rule: 'second_planner_required' } });
  const second = await t.asUser({ id: 'second-planner' }, { permissions: 'all' });
  await grantFor(t, second, { capabilities, dataClasses: ['talent'] });
  await expect(confirmNomination(t.ctx, { nominationId: nomination.id, soleAuthority: true })).rejects.toMatchObject({ details: { rule: 'second_planner_required' } });
  const confirmed = await second.request(manageRoute, { method: 'POST', headers: { 'if-match': '"1"' }, body: { action: 'confirm', input: { nominationId: nomination.id } } });
  expect(confirmed.status).toBe(200);
  expect(await plan(t.ctx, { planId: result.id })).toMatchObject({ successors: [{ name: 'Workshop Technician', state: 'confirmed' }] });
  await expect(retirePlan(t.ctx, { planId: result.id }, { expectedVersion: 99 })).rejects.toMatchObject({ code: 'version_conflict' });
});

it('logs access, blanks an uncovered nominee, and excludes their own nomination', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [entity, other] = await testLegalEntities(t, 2);
  const date = LocalDate.parse('2026-11-14');
  const unit = await saveUnit(t.ctx, { name: 'Dispatch', typeCode: 'department', legalEntityId: entity!, validFrom: date });
  const job = await saveJob(t.ctx, { code: 'DISPATCH', title: 'Dispatch', validFrom: date });
  const successor = t.people.addRelationship({ name: 'Outside the scoped entity', legalEntityId: other!, start: date });
  await grantFor(t, t, { capabilities, dataClasses: ['talent'] });
  const row = await declarePlan(t.ctx, { post: { kind: 'job_in_unit', jobId: job.id, unitId: unit.id }, criteria: ['impact'], rationale: 'Dispatch continuity' });
  await nominate(t.ctx, { planId: row.id, relationshipId: successor.relationshipId, readiness: 'ready_now', justification: 'Dispatch experience' });
  const reader = await t.asUser({ id: 'scoped-planner' }, { permissions: 'all' });
  await grantFor(t, reader, { capabilities, legalEntityIds: [entity!], dataClasses: ['talent'] });
  const view = await plan(reader.ctx, { planId: row.id });
  expect(view?.successors).toEqual([expect.objectContaining({ name: null, id: null })]);
  expect(view?.successors[0]).not.toHaveProperty('justification');
  const logs = await t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'scoped-planner')));
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ dataClass: 'talent' });
  await expect(exportPlans(reader.ctx, { mode: 'print', reason: 'Bench review' })).rejects.toMatchObject({ code: 'no_access' });
  await grantFor(t, reader, { capabilities: [...capabilities, 'huvela.succession.export'], legalEntityIds: [entity!], dataClasses: ['talent'] });
  const printed = await exportPlans(reader.ctx, { mode: 'print', reason: 'Bench review' });
  expect(printed).toMatchObject([{ id: row.id, successors: [{ name: null, id: null }] }]);
  expect(JSON.stringify(printed)).not.toContain('Dispatch experience');
  await linkFor(t, reader, successor.personId);
  expect((await plan(reader.ctx, { planId: row.id }))?.successors).toEqual([]);
});

it('keeps a confidential pool and closes a review with a stale, disposal-clocked judgement', async () => {
  const clock = manualClock(Instant.parse('2026-11-14T12:00:00Z'));
  const t = await createTestContext({ permissions: 'all', clock });
  await ensureDefaults(t.ctx);
  const [entity] = await testLegalEntities(t, 1);
  const date = LocalDate.parse('2026-11-14');
  const unit = await saveUnit(t.ctx, { name: 'Shipping', typeCode: 'department', legalEntityId: entity!, validFrom: date });
  const owner = t.people.addRelationship({ name: 'Shipping Lead', legalEntityId: entity!, unitIds: [unit.id], start: date });
  const worker = t.people.addRelationship({ name: 'Shipping Operator', legalEntityId: entity!, unitIds: [unit.id], start: date });
  await grantFor(t, t, { capabilities, dataClasses: ['talent'] });
  const pool = await savePool(t.ctx, { unitId: unit.id, ownerRelationshipId: owner.relationshipId, name: 'Shipping bench', purpose: 'Cross-training', reviewBy: date });
  const membership = await proposeMembership(t.ctx, { poolId: pool.id, relationshipId: worker.relationshipId, justification: 'Shipping experience' });
  await decideMembership(t.ctx, { membershipId: membership.id, accept: true });
  expect(await pools(t.ctx, {})).toMatchObject([{ members: [{ name: 'Shipping Operator', state: 'active' }] }]);
  const review = await planReview(t.ctx, { unitIds: [unit.id], date });
  const risk = await recordExitRisk(t.ctx, { relationshipId: worker.relationshipId, level: 'high', impact: 'medium', reasons: ['growth'], note: 'Requested a growth opportunity', reviewBy: date, reviewId: review.id });
  await closeReview(t.ctx, { reviewId: review.id }, { expectedVersion: 2 });
  expect(await reviews(t.ctx, {})).toMatchObject([{ state: 'closed', discussedCount: 1 }]);
  expect(await talentCard(t.ctx, { personId: worker.personId })).toMatchObject({ exitRisks: [{ stale: false }], placements: [] });
  clock.set(Instant.parse('2026-11-15T12:00:00Z'));
  expect(await talentCard(t.ctx, { personId: worker.personId })).toMatchObject({ exitRisks: [{ stale: true }] });
  expect(await clockedItemOf(t.ctx, { clock: riskClock, item: { kind: riskKind, id: risk.id } })).toMatchObject({ dueOn: '2027-11-14' });
  clock.set(Instant.parse('2027-11-14T12:00:00Z'));
  expect(await talentCard(t.ctx, { personId: worker.personId })).toMatchObject({ exitRisks: [] });
  const batch = await proposeDisposal(t.ctx, {});
  expect(batch?.clockedItems).toMatchObject([{ item: { kind: riskKind, id: risk.id } }]);
  if (!batch) throw new Error('Expected the overdue judgement in a disposal batch');
  await approveDisposal(t.ctx, { batchId: batch.id, reason: 'Retention review' });
  await expectAuditEvent(t, { action: 'succession.exit_risk.disposed' }, () => executeDisposal(t.ctx, { batchId: batch.id }));
  expect(await clockedItemOf(t.ctx, { clock: riskClock, item: { kind: riskKind, id: risk.id } })).toMatchObject({ state: 'disposed' });
});

const movement = defineCommand('test.successionMovement', async (ctx, input: Parameters<typeof reactToMovement>[1]) => {
  await reactToMovement(ctx, input);
  await recordTestAuditEvent(ctx);
});
const merge = defineCommand('test.successionMerge', async (ctx, input: Parameters<ReturnType<typeof mergeRepoints>[number]['repoint']>[1]) => {
  const adapter = mergeRepoints().find(item => item.module === 'succession');
  if (!adapter) throw new Error('Succession merge adapter was not registered');
  await adapter.repoint(ctx, input);
});

it('records sole authority, refuses overlapping merges and lapses a nominee after their last relationship ends', async () => {
  const clock = manualClock(Instant.parse('2026-11-14T12:00:00Z'));
  const t = await createTestContext({ permissions: 'all', clock });
  await ensureDefaults(t.ctx);
  const [entity] = await testLegalEntities(t, 1);
  const date = LocalDate.parse('2026-11-14');
  const unit = await saveUnit(t.ctx, { name: 'Machine shop', typeCode: 'department', legalEntityId: entity!, validFrom: date });
  const job = await saveJob(t.ctx, { code: 'SHOP', title: 'Shop lead', validFrom: date });
  const first = t.people.addRelationship({ name: 'First nominee', legalEntityId: entity!, start: date, end: date });
  const second = t.people.addRelationship({ name: 'Second nominee', legalEntityId: entity!, start: date });
  await grantFor(t, t, { capabilities, dataClasses: ['talent'] });
  const row = await declarePlan(t.ctx, { post: { kind: 'job_in_unit', jobId: job.id, unitId: unit.id }, criteria: ['impact'], rationale: 'Keep the workshop staffed' });
  const nomination = await nominate(t.ctx, { planId: row.id, relationshipId: first.relationshipId, readiness: 'ready_now', justification: 'Shop experience' });
  await expectAuditEvent(t, { action: 'succession.nomination.confirmed', reason: 'Sole authority' }, () =>
    confirmNomination(t.ctx, { nominationId: nomination.id, soleAuthority: true }));
  await nominate(t.ctx, { planId: row.id, relationshipId: second.relationshipId, readiness: 'ready_now', justification: 'Shift coverage' });
  await expect(merge(t.ctx, { from: first.personId, to: second.personId })).rejects.toMatchObject({ details: { rule: 'merge_overlapping_nominations' } });
  await movement(t.ctx, { personId: first.personId, relationshipId: first.relationshipId, legalEntityId: entity!, movementId: newId(),
    type: 'termination', effectiveDate: date, reasonClass: null, factGroups: [], correctsMovementId: null, batchId: null });
  expect((await plan(t.ctx, { planId: row.id }))?.successors).toEqual(expect.arrayContaining([expect.objectContaining({ id: nomination.id, state: 'confirmed' })]));
  clock.set(Instant.parse('2026-11-15T12:00:00Z'));
  await runDue(t.ctx, {});
  expect((await plan(t.ctx, { planId: row.id }))?.successors).toEqual(expect.arrayContaining([expect.objectContaining({ id: nomination.id, state: 'lapsed' })]));
});

const riskMarker = 'Confidential succession matrix note';
async function arrangeRisk(t: TestContext, subject: Pick<AccessSubject, 'relationshipId' | 'personId'>) {
  await ensureDefaults(t.ctx);
  await recordExitRisk(t.ctx, { relationshipId: subject.relationshipId, level: 'medium', impact: 'high', reasons: ['growth'], note: riskMarker });
  return { request: { query: { view: 'person', personId: subject.personId } }, markers: [riskMarker] };
}
describeAccessCases({
  name: 'GET succession Talent Card', route: plannerRoute,
  async arrange(t) {
    const [entity] = await testLegalEntities(t, 1);
    return (await arrangeRisk(t, t.people.addRelationship({ name: 'Talent Card subject', legalEntityId: entity!, start: LocalDate.parse('2026-01-01') }))).request;
  },
  anotherOrganization: response => expect(response.body).toBeNull(),
});

it.each([
  { name: 'succession-only', codes: ['huvela.succession.read'], dataClasses: ['talent'] as const, covered: true },
  { name: 'calibration-only', codes: ['huvela.talent.read'], dataClasses: ['talent'] as const, covered: true },
  { name: 'without the class', codes: capabilities, dataClasses: ['directory'] as const, covered: true },
  { name: 'outside the legal entity', codes: capabilities, dataClasses: ['talent'] as const, covered: false },
])('conceals the Talent Card from a reader $name', async ({ codes, dataClasses, covered }) => {
  const t = await createTestContext({ permissions: 'all' });
  const [entity, other] = await testLegalEntities(t, 2);
  await grantFor(t, t, { capabilities, dataClasses: ['talent'] });
  const subject = t.people.addRelationship({ name: 'Talent Card subject', legalEntityId: entity!, start: LocalDate.parse('2026-01-01') });
  const { request } = await arrangeRisk(t, subject);
  const recipient = await t.asUser({ id: 'limited-talent-reader' }, { permissions: 'all' });
  await grantFor(t, recipient, { capabilities: codes, dataClasses: [...dataClasses], legalEntityIds: [covered ? entity! : other!] });
  expect((await recipient.request(plannerRoute, request)).body).toBeNull();
  expect((await t.request(plannerRoute, request)).body).toMatchObject({ exitRisks: [{ note: riskMarker }] });
});
