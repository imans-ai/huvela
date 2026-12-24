import { expect, it } from 'vitest';
import { benefitPlans, benefitSettings, publishPlanVersion, renameBenefitPlan, savePlan } from '../../../server/areas/benefits';
import { LocalDate } from '../../../server/kernel/time';
import { newId } from '../../../server/kernel/ids';
import type { RelationshipPredicate } from '../../../server/kernel/people-port';
import { createTestContext, expectAuditEvent, testLegalEntities } from '../../support';

it('publishes immutable, non-overlapping terms for a Legal Entity', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const plan = await expectAuditEvent(t, { action: 'benefits.plan.saved' }, () => savePlan(t.ctx, {
    name: 'Fictional meal card', kind: 'meal', delivery: 'card',
  }));
  const terms = {
    planId: plan.id,
    legalEntityId: legalEntityId!,
    from: LocalDate.parse('2026-01-01'),
    until: LocalDate.parse('2027-01-01'),
    source: 'policy' as const,
    mode: 'self_service' as const,
    currency: 'EUR',
    counting: 'planned_working_days' as const,
    options: [{ code: 'standard', name: 'Standard', employer: '12.50', employee: '0' }],
  };
  const version = await publishPlanVersion(t.ctx, terms);
  await expect(publishPlanVersion(t.ctx, { ...terms, from: LocalDate.parse('2026-06-01') }))
    .rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expect(savePlan(t.ctx, { id: plan.id, name: 'Renamed', kind: 'meal', delivery: 'card' }, { expectedVersion: 0 }))
    .rejects.toMatchObject({ code: 'version_conflict' });
  expect(await benefitPlans(t.ctx, { legalEntityId: legalEntityId!, date: terms.from })).toEqual([
    expect.objectContaining({ id: plan.id, terms: expect.objectContaining({ id: version.id, options: terms.options }) }),
  ]);
  expect(await benefitPlans(t.ctx, { legalEntityId: legalEntityId!, date: terms.until })).toEqual([]);
  const bare = await savePlan(t.ctx, { name: 'Draft plan', kind: 'meal', delivery: 'card' });
  const other = await createTestContext({ permissions: 'all' });
  const viewer = await t.asUser({ id: 'benefits-viewer', name: 'Viewer' }, { permissions: ['huvela.benefits.view'] });
  await expect(benefitSettings(viewer.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  expect(await benefitSettings(other.ctx, {})).toEqual([]);
  expect(await benefitSettings(t.ctx, {})).toEqual([
    expect.objectContaining({ id: bare.id, versions: [] }),
    expect.objectContaining({ id: plan.id, versions: [expect.objectContaining({ id: version.id, until: terms.until })] }),
  ]);
  await expect(renameBenefitPlan(t.ctx, { id: plan.id, name: 'Renamed meal card' }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expect(renameBenefitPlan(t.ctx, { id: plan.id, name: 'Renamed meal card' }, { expectedVersion: plan.version })).resolves.toMatchObject({ name: 'Renamed meal card' });
  const successor = await expectAuditEvent(t, { action: 'benefits.plan_version.published' }, () => publishPlanVersion(t.ctx, {
    ...terms, from: terms.until, until: undefined, waitingDays: 30,
  }));
  expect(await benefitPlans(t.ctx, { legalEntityId: legalEntityId!, date: terms.from })).toMatchObject([{ terms: { id: version.id, until: terms.until } }]);
  expect(await benefitPlans(t.ctx, { legalEntityId: legalEntityId!, date: terms.until })).toMatchObject([{ terms: { id: successor.id, waitingDays: 30 } }]);
  const changeOn = LocalDate.parse('2027-02-01');
  const predicateGroups: RelationshipPredicate[][] = [
    [{ kind: 'unit', values: [newId()], descendants: false }, { kind: 'job', values: [newId()] }, { kind: 'manages_people' }],
    [{ kind: 'relationship_kind', values: ['employee'] }, { kind: 'worker_category', values: ['101'] }, { kind: 'work_arrangement', values: ['hybrid'] }, { kind: 'tenure', values: ['years_1_to_3'] }],
  ];
  const revised = await publishPlanVersion(t.ctx, { ...terms, from: changeOn, until: undefined, replacesId: successor.id, waitingDays: 60, predicateGroups });
  expect(await benefitPlans(t.ctx, { legalEntityId: legalEntityId!, date: terms.until })).toMatchObject([{ terms: { id: successor.id, waitingDays: 30 } }]);
  expect(await benefitPlans(t.ctx, { legalEntityId: legalEntityId!, date: changeOn })).toMatchObject([{ terms: { id: revised.id, waitingDays: 60 } }]);
  expect((await benefitSettings(t.ctx, {})).find(row => row.id === plan.id)?.versions).toMatchObject([
    { id: version.id, until: terms.until }, { id: successor.id, until: changeOn }, { id: revised.id, until: null, terms: { predicateGroups } },
  ]);
});
