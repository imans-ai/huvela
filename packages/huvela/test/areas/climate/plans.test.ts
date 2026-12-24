import { describe, expect, it } from 'vitest';
import { actionPlans, activatePlan, advanceSharing, closePlan, closeRound, getPlan, myInvitations, myPlans, openRound, planSources, recordOutcome, roundResults, savePlan, saveSeries, scheduleRound } from '../../../server/areas/climate';
import planRoute from '../../../server/api/huvela/ui/climate/plans/[planId].get';
import { addAction, recordPlanUpdate } from '../../../server/kernel/action-plans';
import type { Id } from '../../../server/kernel/ids';
import { homeCards } from '../../../server/kernel/nav';
import { drainOutbox } from '../../../server/kernel/outbox';
import { submitAnswers } from '../../../server/kernel/questionnaire';
import { expectAuditEvent, grantFor } from '../../support';
import { EVERYONE, PRODUCTION, type World, day, days, window, world } from './world';

async function release(w: World, seriesId: Id, point: number) {
  const round = await scheduleRound(w.t.ctx, {
    surveyId: w.pulse.id, seriesId, identityMode: 'anonymous', audience: EVERYONE,
    dimensions: ['unit_top', 'reporting_group'], unitLevel: 1, shareReportingGroup: true, ...window(w),
  });
  const opened = await openRound(w.t.ctx, { roundId: round.id }, { expectedVersion: round.version });
  const beforeAnswering = await myInvitations(w.sales[1]!.user!.ctx, {});
  for (const [index, member] of [...w.production, ...w.maintenance, ...w.quality, ...w.plant, ...w.sales].entries()) {
    const [invite] = await myInvitations(member.user!.ctx, {});
    const score = point + (index % 3) - 1;
    await submitAnswers(member.user!.ctx, { admissionId: invite!.admissionId, answers: {
      b_workload_1: score, b_manager_1: score, b_communication_1: score, b_enps_1: 6 + index % 4,
      b_recognition_1: score, b_growth_1: score, b_voice_respect_1: score,
    } });
  }
  w.clock.advance(days(14));
  await closeRound(w.t.ctx, { roundId: round.id }, { expectedVersion: opened.version });
  return { roundId: round.id, planLine: beforeAnswering[0]?.planLine };
}

describe('Action Plans from a Release', () => {
  it('checks the source, publishes the reason, and compares the next Release without deciding the outcome', async () => {
    const w = await world();
    const permissions = ['huvela.climate.manage', 'huvela.climate_results.read', 'huvela.climate_plans.manage'] as const;
    const owner = await w.t.asUser(w.production[0]!.user!.session.user, { permissions: [...permissions] });
    await grantFor(w.t, owner, { capabilities: permissions, dataClasses: [] });
    const series = await saveSeries(w.t.ctx, { surveyId: w.pulse.id, cadenceDays: 91 });
    const { roundId: first } = await release(w, series.id, 3);
    const results = await roundResults(owner.ctx, { roundId: first });
    const total = results.rows.find(row => row.depth === 0)!;
    const source = { roundId: first, cellKey: total.key, kind: 'theme', key: 'workload' } as const;
    const input = { source, title: 'Improve workload', heard: 'Workload is uneven', objective: 'More predictable shifts', willDo: 'Review shift planning', ownerPersonId: w.production[0]!.personId, dueOn: day('2028-01-01'), visibility: 'organization' } as const;
    await expect(savePlan(owner.ctx, { ...input, source: { ...source, kind: 'item', key: 'x_improve' } })).rejects.toMatchObject({ code: 'invalid_input' });
    const hidden = results.rows.find(row => row.depth === 2 && row.themes.workload?.state !== 'value')!;
    await expect(savePlan(owner.ctx, { ...input, source: { ...source, cellKey: hidden.key } })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const draft = await expectAuditEvent(w.t, { action: 'climate.plan.finding_saved' }, () => savePlan(owner.ctx, input));
    const action = await addAction(owner.ctx, { planId: draft.planId, title: 'Review the roster', ownerPersonId: w.sales[0]!.personId, dueOn: input.dueOn });
    const plan = await getPlan(owner.ctx, { planId: draft.planId });
    await expect(activatePlan(owner.ctx, { planId: draft.planId }, { expectedVersion: draft.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const active = await activatePlan(owner.ctx, { planId: draft.planId }, { expectedVersion: plan.plan.version });
    const updated = await recordPlanUpdate(owner.ctx, { planId: draft.planId, status: 'on_track', note: 'Private team note' }, { expectedVersion: active.version });
    const accessCases = [
      { viewer: w.sales[0]!.user!, access: 'summary', actions: [action.actionId] },
      { viewer: w.sales[1]!.user!, access: null, actions: [] },
    ];
    for (const row of accessCases) {
      const read = getPlan(row.viewer.ctx, { planId: draft.planId });
      if (row.access) {
        expect(await read).toMatchObject({ finding: null, plan: { access: row.access, actions: row.actions.map(id => ({ id })), updates: [] } });
      }
      else await expect(read).rejects.toMatchObject({ code: 'not_found' });
    }
    const routeView = await w.sales[0]!.user!.request(planRoute, { params: { planId: draft.planId } });
    expect(routeView).toMatchObject({ status: 200 });
    expect(await myPlans(w.sales[1]!.user!.ctx, {})).toEqual([]);
    await closePlan(owner.ctx, { planId: draft.planId, outcome: 'not_pursued', reason: 'A different schedule was agreed' }, { expectedVersion: updated.version });
    await advanceSharing(owner.ctx, { roundId: first, stage: 'everyone' }, { expectedVersion: 1 });
    expect(await myPlans(w.sales[1]!.user!.ctx, {})).toMatchObject([{ id: draft.planId, state: 'not_pursued', reason: 'A different schedule was agreed' }]);
    await expect(getPlan(w.sales[1]!.user!.ctx, { planId: draft.planId })).rejects.toMatchObject({ code: 'not_found' });
    await drainOutbox(w.t.ctx);
    expect((await homeCards(w.sales[1]!.user!.ctx)).cards).toContainEqual({ id: 'climate.action-plans', data: [input.title] });

    const head = w.production[1]!;
    w.t.people.setUnitHead(PRODUCTION, head.relationshipId);
    const manager = await w.t.asUser(head.user!.session.user, { permissions: ['huvela.climate_plans.team', 'huvela.climate_results.team', 'huvela.self.use'] });
    expect(await planSources(manager.ctx, { roundId: first })).toEqual([]);
    w.clock.advance(days(8));
    const choices = await planSources(manager.ctx, { roundId: first });
    expect(choices).toHaveLength(1);
    const teamSource = { ...source, cellKey: choices[0]!.cellKey };
    await expect(savePlan(manager.ctx, input)).rejects.toMatchObject({ code: 'no_access' });
    const team = await savePlan(manager.ctx, { ...input, source: teamSource, visibility: 'group', ownerPersonId: head.personId });
    await activatePlan(manager.ctx, { planId: team.planId }, { expectedVersion: team.version });
    expect((await myPlans(w.production[2]!.user!.ctx, {})).map(row => row.id)).toContain(team.planId);
    expect((await myPlans(w.sales[1]!.user!.ctx, {})).map(row => row.id)).not.toContain(team.planId);
    expect((await actionPlans(manager.ctx, {})).items.map(row => row.id)).toContain(team.planId);
    w.t.people.setUnitHead(PRODUCTION, null);
    expect((await getPlan(owner.ctx, { planId: team.planId })).finding?.ownerLeft).toBe(true);
    w.clock.advance(days(30));
    const { roundId: second, planLine } = await release(w, series.id, 4);
    expect(planLine).toEqual({ completed: 0, notPursued: 1 });
    expect(await getPlan(owner.ctx, { planId: draft.planId })).toMatchObject({ finding: { comparison: { roundId: second, before: 33, after: 67, delta: { points: 34 } }, outcome: null } });
    const other = await w.t.asUser({ id: 'climate-plan-other-owner' }, { permissions: [...permissions] });
    await grantFor(w.t, other, { capabilities: permissions, dataClasses: [] });
    await expect(recordOutcome(other.ctx, { planId: draft.planId, outcome: 'improved' })).rejects.toMatchObject({ code: 'no_access' });
    await expectAuditEvent(w.t, { action: 'climate.plan.outcome_recorded' }, () => recordOutcome(owner.ctx, { planId: draft.planId, outcome: 'improved' }, { expectedVersion: 1 }));
    expect(await getPlan(owner.ctx, { planId: draft.planId })).toMatchObject({ finding: { outcome: 'improved' } });
  }, 120_000);
});
