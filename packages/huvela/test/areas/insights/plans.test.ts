import { expect, it } from 'vitest';
import { actionPlan, actionPlanOverview, activateActionPlan, addAction, closeActionPlan, openActionPlan, recordReview } from '../../../server/areas/insights';
import { compose } from '../../../server/composition';
import { registerActionSummarySource } from '../../../server/kernel/action-plans';
import { openResult, publishMetricVersion, registerFactSource, registerMetric } from '../../../server/kernel/analytics';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { analyticsTestSpine, employmentSource, smallTeams, spineRow, useFakeSpine, worldOf } from '../../kernel/analytics/fakes';
import { createFixtureTables, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

it('opens a finding, records a same-definition Metric review, and keeps evidence out of the assignee summary', async () => {
  compose();
  await createFixtureTables({ analyticsTestSpine });
  const cleanup = [useFakeSpine(), registerFactSource(employmentSource), registerMetric({ code: 'test.plan_stock', labelKey: 'huvela.test.stock', definition: smallTeams })];
  try {
    const clock = manualClock(Instant.parse('2026-12-10T12:00:00Z'));
    const t = await createTestContext({ clock, permissions: 'all' });
    const reader = await t.asUser({ id: 'plan-reader' }, { permissions: ['huvela.insights.view'] });
    const doer = await t.asUser({ id: 'plan-doer' }, { permissions: ['huvela.insights.view', 'huvela.self.use'] });
    const [entity] = await testLegalEntities(t, 1);
    const from = LocalDate.parse('2026-10-01');
    const november = LocalDate.parse('2026-11-01');
    const reviewOn = LocalDate.parse('2026-11-30');
    const world = worldOf(t.organization.id);
    world.closedThrough = reviewOn;
    for (let index = 0; index < 4; index++) {
      const start = index === 3 ? november : from;
      const { personId, relationshipId } = t.people.addRelationship({ name: `Plan fixture ${index}`, legalEntityId: entity!, start });
      world.spine.push(spineRow({ personId, relationshipId, legalEntityId: entity!, from: start, units: [] }));
      world.employment.push({ row: { relationship: relationshipId, from: start, to: null, fte: '1' }, knownFrom: clock.now() });
      await t.db.insert(analyticsTestSpine).values({ organizationId: t.organization.id, legalEntityId: entity!, relationshipId, personId });
    }
    const profile = { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] } as const;
    const owner = t.people.addRelationship({ name: 'Plan owner', legalEntityId: entity!, start: from }).personId;
    const assignee = t.people.addRelationship({ name: 'Action owner', legalEntityId: entity!, start: from }).personId;
    const worker = await t.asUser({ id: 'assigned-worker' }, { permissions: ['huvela.insights.view', 'huvela.self.use'] });
    await linkFor(t, worker, assignee);
    await grantFor(t, t, profile);
    await grantFor(t, reader, profile);
    await grantFor(t, doer, { ...profile, legalEntityIds: [entity!] });
    const draft = await openActionPlan(t.ctx, {
      title: 'Review staffing', ownerPersonId: owner, finding: 'Stock is below target', expectedEffect: { target: 5 }, reviewOn,
      query: { metric: 'test.plan_stock', dimensions: [], filters: {}, period: { from, to: LocalDate.parse('2026-10-31') }, granularity: 'month', scope: { kind: 'organization' } },
    });
    const { planId } = draft;
    expect(await actionPlan(reader.ctx, { planId })).toMatchObject({ plan: { originKind: 'insights.metric_finding', access: 'view' }, finding: { baseline: { value: 3 }, expectedEffect: { target: 5 } } });
    const action = await addAction(t.ctx, { planId, title: 'Review the rota', ownerPersonId: assignee, dueOn: LocalDate.parse('2026-12-15') }, { expectedVersion: draft.version });
    expect(action.state).toBe('open');
    const active = await activateActionPlan(t.ctx, { planId }, { expectedVersion: draft.version + 1 });
    cleanup.push(publishMetricVersion('test.plan_stock', { ...smallTeams, version: 2 }));
    const review = await recordReview(t.ctx, { planId, on: reviewOn, observation: 'Still below target', judgement: 'insufficient' }, { expectedVersion: active.version });
    expect(await actionPlan(reader.ctx, { planId })).toMatchObject({ finding: { metric: { version: 1 }, reviews: [{ followUp: { value: 4, to: reviewOn }, change: 1, judgement: 'insufficient', definitionChanged: true }] } });
    expect(await openResult(reader.ctx, review.followUpResultId)).toMatchObject({ queries: [{ version: 1 }] });
    cleanup.push(registerActionSummarySource({
      key: 'test.safety_actions', labelKey: 'huvela.test.safety',
      async summaries(ctx) {
        return ctx.can('huvela.insights.plans_manage')
          ? [{ id: 'inspection', title: 'Inspect the guard', open: true, overdue: false, dueOn: null, ownerPersonId: null,
              state: 'open', stateLabelKey: 'huvela.test.open', href: '/huvela/safety/inspections/inspection' }]
          : [];
      },
    }));
    expect((await actionPlanOverview(t.ctx, {})).items.map(row => row.origin)).toEqual(['insights.metric_finding', 'test.safety_actions']);
    expect((await actionPlanOverview(reader.ctx, {})).items.map(row => row.origin)).toEqual(['insights.metric_finding']);
    expect((await actionPlanOverview(reader.ctx, { origins: ['insights.metric_finding'] })).items.map(row => row.id)).toEqual([planId]);
    expect((await actionPlanOverview(reader.ctx, { origins: ['climate.round'] })).items).toEqual([]);
    expect((await actionPlanOverview(doer.ctx, {})).items).toEqual([]);
    expect((await actionPlanOverview(worker.ctx, {})).items).toMatchObject([{ id: planId, access: 'summary' }]);
    expect(await actionPlan(worker.ctx, { planId })).toMatchObject({ finding: null, plan: { access: 'summary', actions: [{ title: 'Review the rota' }] } });
    await expect(openResult(worker.ctx, review.followUpResultId)).rejects.toMatchObject({ code: 'no_access' });
    await expect(closeActionPlan(t.ctx, { planId, outcome: 'not_pursued', reason: 'Staffing plan superseded' })).resolves.toMatchObject({ state: 'not_pursued' });
  }
  finally { for (const release of cleanup.reverse()) release(); }
});
