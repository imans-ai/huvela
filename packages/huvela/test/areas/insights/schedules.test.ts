import { expect, it } from 'vitest';
import { alertRule, deliveries, registerScheduleAuthority, saveAlertRule, saveView, scheduleDelivery } from '../../../server/areas/insights';
import { accessAdministrator, createFixtureTables, createTestContext, grantFor, testLegalEntities } from '../../support';
import { endGrant } from '../../../server/kernel/access';
import { registerFactSource, registerMetric } from '../../../server/kernel/analytics';
import { compose } from '../../../server/composition';
import { newId } from '../../../server/kernel/ids';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { analyticsTestSpine, employmentSource, smallTeams, spineRow, useFakeSpine, worldOf } from '../../kernel/analytics/fakes';

it('pauses a delivery if a recipient’s Grant has changed and refuses a person cell', async () => {
  const clock = manualClock(Instant.parse('2026-10-20T12:00:00Z'));
  const permissions = ['huvela.insights.view', 'huvela.insights.explore', 'huvela.insights.alerts_manage'] as const;
  const t = await createTestContext({ clock, permissions });
  const reader = await t.asUser({ id: 'schedule-reader' }, { permissions: 'all' });
  const job = await t.asMachine({ id: 'job:huvela.scheduler.wake', label: 'Scheduler' });
  const profile = { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] } as const;
  await grantFor(t, t, profile);
  const grant = await grantFor(t, reader, profile);
  const unbind = registerScheduleAuthority(async () => permissions);
  try {
    const saved = await saveView(t.ctx, { title: 'Monthly stock', query: {
      metrics: ['people.headcount'], granularity: 'month', display: 'table', scope: { kind: 'organization' },
      period: { from: LocalDate.parse('2026-09-01'), to: LocalDate.parse('2026-09-30') },
    } });
    const rule = { viewId: saved.id, cadence: 'month', recipientUserIds: [reader.session.user.id], comparison: 'above', threshold: 0 } as const;
    await expect(saveAlertRule(t.ctx, { ...rule, coordinates: { person: 'someone' } })).rejects.toMatchObject({ code: 'invalid_input' });
    const alert = await saveAlertRule(t.ctx, rule);
    expect(await alertRule(t.ctx, alert.id)).toMatchObject({ state: 'active' });
    const delivery = await scheduleDelivery(t.ctx, { viewId: saved.id, cadence: 'month', recipientUserIds: [reader.session.user.id] });
    clock.set(Instant.parse('2026-11-08T12:00:00Z'));
    await runDue(job.ctx);
    expect(await deliveries(t.ctx, {})).toMatchObject([{ id: delivery.id, state: 'active', lastRun: '2026-10-31' }]);
    await endGrant((await accessAdministrator(t)).ctx, { id: grant.id, reason: 'Test ended access' });
    clock.set(Instant.parse('2026-12-08T12:00:00Z'));
    await runDue(job.ctx);
    expect(await deliveries(t.ctx, {})).toMatchObject([{ id: delivery.id, state: 'paused', pauseReason: 'access_changed' }]);
  }
  finally { unbind(); }
});

it('evaluates each recipient’s cell and fires once across a suppressed period', async () => {
  compose();
  await createFixtureTables({ analyticsTestSpine });
  const cleanup = [useFakeSpine(), registerFactSource(employmentSource), registerMetric({ code: 'test.alert_stock', labelKey: 'huvela.test.stock', definition: smallTeams })];
  const clock = manualClock(Instant.parse('2026-10-20T12:00:00Z'));
  const permissions = ['huvela.insights.view', 'huvela.insights.explore', 'huvela.insights.alerts_manage', 'huvela.legal_entities.manage'] as const;
  const t = await createTestContext({ clock, permissions });
  const setup = await t.asUser({ id: 'structure-setup' }, { permissions: 'all' });
  const narrow = await t.asUser({ id: 'alert-narrow' }, { permissions });
  const job = await t.asMachine({ id: 'job:huvela.scheduler.wake', label: 'Scheduler' });
  cleanup.push(registerScheduleAuthority(async () => permissions));
  try {
    const [one, two] = await testLegalEntities(setup, 2);
    const world = worldOf(t.organization.id);
    world.closedThrough = LocalDate.parse('2026-12-31');
    const profile = { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] } as const;
    await grantFor(t, t, profile);
    await grantFor(t, narrow, { ...profile, legalEntityIds: [one!] });
    for (const [index, legalEntityId] of [one!, two!, two!, two!, two!, two!].entries()) {
      const from = LocalDate.parse(index >= 4 ? '2026-12-01' : '2026-10-01');
      const to = index === 2 || index === 3 ? LocalDate.parse('2026-11-01') : null;
      const personId = newId();
      const relationshipId = newId();
      world.spine.push({ ...spineRow({ personId, relationshipId, legalEntityId, from, units: [] }), to });
      world.employment.push({ row: { relationship: relationshipId, from, to, fte: '1' }, knownFrom: clock.now() });
      await t.db.insert(analyticsTestSpine).values({ organizationId: t.organization.id, legalEntityId, relationshipId, personId });
    }
    const view = await saveView(t.ctx, { title: 'Stock over threshold', query: {
      metrics: ['test.alert_stock'], granularity: 'month', display: 'table', scope: { kind: 'organization' },
      period: { from: LocalDate.parse('2026-10-01'), to: LocalDate.parse('2026-10-31') },
    } });
    const rule = await saveAlertRule(t.ctx, { viewId: view.id, cadence: 'month', comparison: 'above', threshold: 2, recipientUserIds: [t.session.user.id, narrow.session.user.id] });
    clock.set(Instant.parse('2026-11-02T12:00:00Z'));
    await runDue(job.ctx);
    expect(await alertRule(t.ctx, rule.id)).toMatchObject({ condition: 'firing', firings: [{ periodEnd: '2026-10-31' }] });
    expect(await alertRule(narrow.ctx, rule.id)).toMatchObject({ condition: 'unavailable', firings: [] });
    clock.set(Instant.parse('2026-12-02T12:00:00Z'));
    await runDue(job.ctx);
    expect(await alertRule(t.ctx, rule.id)).toMatchObject({ condition: 'unavailable', firings: [{ periodEnd: '2026-10-31' }] });
    clock.set(Instant.parse('2027-01-02T12:00:00Z'));
    await runDue(job.ctx);
    expect(await alertRule(t.ctx, rule.id)).toMatchObject({ condition: 'firing', firings: [{ periodEnd: '2026-10-31' }] });
  }
  finally { for (const release of cleanup.reverse()) release(); }
});
