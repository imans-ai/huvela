import { expect, it } from 'vitest';
import { eligibility, publishPlanVersion, saveEligibilityException, savePlan } from '../../../server/areas/benefits';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, grantFor, testLegalEntities } from '../../support';

it('explains eligibility on a date, applies only an in-force exception, and does not disclose it outside the grant', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [entity, otherEntity] = await testLegalEntities(t, 2);
  const from = LocalDate.parse('2025-01-01');
  const before = LocalDate.parse('2025-02-01');
  const during = LocalDate.parse('2025-03-01');
  const after = LocalDate.parse('2025-04-01');
  const worker = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: entity!, start: from });
  const unrelated = await t.asUser({ id: 'unrelated', name: 'Unrelated' }, { permissions: 'all' });
  const capabilities = ['huvela.benefits.view', 'huvela.benefits.manage'];
  await grantFor(t, t, { capabilities, legalEntityIds: [entity!], dataClasses: ['employment', 'payroll_financial'] });
  await grantFor(t, unrelated, { capabilities, legalEntityIds: [otherEntity!], dataClasses: ['employment', 'payroll_financial'] });
  const p = await savePlan(t.ctx, { name: 'Meal card', kind: 'meal', delivery: 'card' });
  await publishPlanVersion(t.ctx, {
    planId: p.id, legalEntityId: entity!, from, source: 'policy', mode: 'self_service', currency: 'EUR', counting: 'fixed_monthly',
    options: [{ code: 'standard', name: 'Standard', employer: '20', employee: '0' }],
    predicateGroups: [[{ kind: 'legal_entity', values: [otherEntity!] }]],
  });
  const scope = { relationshipId: worker.relationshipId, planId: p.id };
  await saveEligibilityException(t.ctx, { ...scope, from: during, until: after, decision: 'include', reason: 'Temporary secondment' });
  expect(await eligibility(t.ctx, { ...scope, date: before })).toEqual([expect.objectContaining({ eligible: false, predicateGroups: [[false]] })]);
  expect(await eligibility(t.ctx, { ...scope, date: during })).toEqual([expect.objectContaining({ eligible: true, exception: 'include' })]);
  expect(await eligibility(t.ctx, { ...scope, date: after })).toEqual([expect.objectContaining({ eligible: false })]);
  expect(await eligibility(unrelated.ctx, { ...scope, date: during })).toEqual([]);
});
