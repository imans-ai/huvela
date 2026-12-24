import { expect, it } from 'vitest';
import diversity from '../../../server/api/huvela/ui/insights/diversity.get';
import { loadDemo } from '../../../server/demo/runner';
import { demo as analyticsDemo } from '../../../server/kernel/analytics/demo';
import { createProfile, grantAccess } from '../../../server/kernel/access';
import { compositionRelease, discoverCompositionRelease } from '../../../server/kernel/analytics';
import { runDue } from '../../../server/kernel/scheduler';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { Instant, manualClock } from '../../../server/kernel/time';
import { accessAdministrator, createTestContext, seen } from '../../support';

it('publishes only through due work at quarter end plus five days and requires an entitlement even for an absent release', async () => {
  const clock = manualClock(Instant.parse('2026-10-04T23:59:00Z'));
  const t = await createTestContext({ clock, permissions: 'all' });
  const job = await t.asMachine({ id: 'job:huvela.scheduler.wake', label: 'Scheduler' });
  const admin = await accessAdministrator(t);
  const reader = await t.asUser({ id: 'diversity-reader' }, { permissions: ['huvela.insights.view', 'huvela.insights.diversity_view'] });
  await seen(reader);
  const profile = await createProfile(admin.ctx, {
    name: 'Diversity Steward', capabilities: ['huvela.insights.view'], dataClasses: ['directory'],
    aggregateEntitlements: ['huvela.insights.diversity_view'],
  });
  const request = { purpose: 'workforce_composition', scope: { kind: 'organization' }, dimension: 'self_identification.race', period: '2026-Q3' } as const;
  await expect(compositionRelease(reader.ctx, request)).rejects.toMatchObject({ code: 'no_access' });
  await grantAccess(admin.ctx, { userId: 'diversity-reader', profileId: profile.id, legalEntityIds: null, unitIds: null, justification: 'Fictional stewardship', reason: 'Test release' });
  await discoverCompositionRelease(t.ctx, undefined);
  await runDue(job.ctx);
  expect(await compositionRelease(reader.ctx, request)).toBeNull();

  clock.set(Instant.parse('2026-10-05T00:00:00Z'));
  await runDue(job.ctx);
  const stored = await compositionRelease(reader.ctx, request);
  expect(stored).toMatchObject({ period: '2026-Q3', referenceOn: '2026-09-30', outcome: 'insufficient', minimum: 5 });
  await discoverCompositionRelease(t.ctx, undefined);
  await runDue(job.ctx);
  expect(await compositionRelease(reader.ctx, request)).toEqual(stored);
  expect(await compositionRelease(reader.ctx, { ...request, period: '2026-Q4' })).toBeNull();
  const response = await reader.request(diversity, { query: { period: '2026-Q3' } });
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ release: stored });
});

it('loads four closed quarters including the Brazilian statutory dimension in a new demo Organization', async () => {
  const clock = manualClock(Instant.parse('2026-11-18T12:00:00Z'));
  const t = await createTestContext({ clock, permissions: 'all' });
  await loadDemo(t.ctx, { seeds: [
    { module: 'structure', demo: structureDemo },
    { module: 'people', demo: null },
    { module: 'analytics', demo: { ...analyticsDemo, dependsOn: [...analyticsDemo.dependsOn, 'structure'] } },
  ] });
  await seen(t);
  const admin = await accessAdministrator(t);
  const profile = await createProfile(admin.ctx, {
    name: 'Demo Review', capabilities: ['huvela.insights.view'], dataClasses: ['directory'],
    aggregateEntitlements: ['huvela.insights.diversity_view'],
  });
  await grantAccess(admin.ctx, { userId: t.session.user.id, profileId: profile.id, legalEntityIds: null, unitIds: null, justification: 'Fictional stewardship', reason: 'Test demo' });
  for (const period of ['2025-Q4', '2026-Q1', '2026-Q2', '2026-Q3']) {
    expect(await compositionRelease(t.ctx, { purpose: 'workforce_composition', scope: { kind: 'organization' }, dimension: 'self_identification.race', period })).toMatchObject({ period });
    expect(await compositionRelease(t.ctx, { purpose: 'workforce_composition', scope: { kind: 'organization' }, dimension: 'statutory_declaration.racaCor', period })).toMatchObject({ period });
  }
});
