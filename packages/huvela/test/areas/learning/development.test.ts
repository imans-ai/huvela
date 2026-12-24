import { expect, it } from 'vitest';
import { assign, assignmentStatus, publishItemVersion, saveCertification, saveItem } from '../../../server/areas/learning';
import { privacy } from '../../../server/areas/learning/privacy';
import { cancelPlan, draftPlan, planFor, saveAction } from '../../../server/areas/performance';
import { newId } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

registerProcessingDeclarations(privacy.map(declaration => ({ module: 'learning', declaration })));

it('uses the real Development Plan registry and withdraws only the assignment owned by its action', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const start = LocalDate.parse('2026-10-01');
  const worker = t.people.addRelationship({ name: 'Rui Luz', start, legalEntityId: legalEntityId! });
  const learner = await t.asUser({ id: 'development-learner' }, { permissions: ['huvela.performance.participate', 'huvela.learning.request', 'huvela.learning.my_records'] });
  await linkFor(t, learner, worker.personId);
  await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.view'], dataClasses: ['development'] });
  const item = await saveItem(t.ctx, { code: 'quality', definition: { title: 'Quality', activities: [{ key: 'main', kind: 'link', required: true }] } });
  await publishItemVersion(t.ctx, { itemId: item.id });
  const cert = await saveCertification(t.ctx, { code: 'operator', title: 'Operator', validity: { kind: 'none' }, scope: 'person', effectiveFrom: start });
  const target = { kind: 'item' as const, id: item.id };
  const other = await assign(t.ctx, { relationshipId: worker.relationshipId, target, origin: 'administrator', originRef: newId() });
  const plan = await draftPlan(learner.ctx, { title: 'Development' });
  const action = await expectAuditEvent(t, { action: 'learning.assignment.opened' }, () => saveAction(learner.ctx, {
    planId: plan.id, kind: 'learning.course', title: 'Quality', ref: `item:${item.id}`,
  }));
  await saveAction(learner.ctx, { planId: plan.id, kind: 'learning.certification', title: 'Operator', ref: cert.code });
  expect((await planFor(learner.ctx, { personId: worker.personId })).active?.actions).toMatchObject([
    { derived: true, state: 'not_started', ref: { label: 'Quality' } }, { derived: true, state: 'not_started', ref: { label: 'Operator' } },
  ]);
  expect(await assignmentStatus(t.ctx, { originRef: action.id })).toMatchObject([{ origin: 'development_plan', state: 'open' }]);
  const current = (await planFor(learner.ctx, { personId: worker.personId })).active!;
  await cancelPlan(learner.ctx, { planId: plan.id }, { expectedVersion: current.version });
  expect(await assignmentStatus(t.ctx, { originRef: action.id })).toMatchObject([{ state: 'withdrawn' }]);
  expect(await assignmentStatus(t.ctx, { assignmentId: other.id })).toMatchObject([{ state: 'open' }]);
});
