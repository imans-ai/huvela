import { expect, it } from 'vitest';
import { PLAN_VIEW, WORKFORCE_VIEW, board, computeWorkforceBaseline, landing, metricCatalogue, myTeamInsights, pinboard, views, workforceBridge } from '../../../server/areas/insights';
import { demo as persons } from '../../../server/areas/people/identity/persons/demo';
import { demo as management } from '../../../server/areas/people/management/demo';
import { demo as movements } from '../../../server/areas/people/movements/engine/demo';
import { demo as chains } from '../../../server/areas/people/relationships/chains/demo';
import { demo as relationships } from '../../../server/areas/people/relationships/core/demo';
import { demo as spine } from '../../../server/areas/people/spine/demo';
import { moduleDefaults, privacyDeclarations } from '../../../server/composition';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { checkMetricFixtures, discoverWorkforceBaseline, evaluate, openResult } from '../../../server/kernel/analytics';
import { analyticsResult } from '../../../server/kernel/analytics/schema';
import { createProfile, grantAccess } from '../../../server/kernel/access';
import { createContext, withActor } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { runDue } from '../../../server/kernel/scheduler';
import { registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { eq } from 'drizzle-orm';
import { accessAdministrator, createTestContext, grantFor, seen, testLegalEntities } from '../../support';

it('distinguishes an empty headcount from turnover with no exposure', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] });
  const query = {
    period: { from: LocalDate.parse('2026-10-01'), to: LocalDate.parse('2026-10-31') },
    granularity: 'total',
    scope: { kind: 'organization' },
  } as const;
  expect((await evaluate(t.ctx, { ...query, metric: 'people.headcount' })).cells[0]).toMatchObject({ state: 'value', value: 0 });
  expect((await evaluate(t.ctx, { ...query, metric: 'people.turnover_rate' })).cells[0]).toMatchObject({ state: 'not_applicable', reason: 'zero_denominator', value: null });
});

it('checks the workforce definitions on the demo cast and reconciles a year of history', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const supporting = new Set(['structure', 'org', 'documents', 'access', 'country', 'catalog', 'rules', 'approvals', 'insights']);
  for (const { module, defaults } of moduleDefaults) registerDefaults(module, defaults);
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  const ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const unregister = registerProcessingDeclarations(privacyDeclarations);
  const loaded = await loadDemo(ctx, {
    seeds: demoSeeds.map(entry => entry.module === 'people'
      ? {
          module: 'people', demo: {
            dependsOn: ['structure', 'org', 'access', 'documents', 'approvals'],
            async seed(ctx, story) {
              for (const part of [persons, relationships, management, movements, chains, spine]) await part.seed(ctx, story);
            },
          },
        }
      : supporting.has(entry.module) ? entry : { ...entry, demo: null }),
  }).finally(unregister);
  if (loaded.status !== 'loaded') throw new Error(`Could not load the demo: ${loaded.status}`);
  const demoManager = withActor(ctx, { kind: 'user', userId: 'demo-persona:manager', name: 'Demo manager' }, ['huvela.team.use']);
  const team = await myTeamInsights(demoManager);
  expect(team.state).toBe('ready');
  expect(team.tiles.headcount).toMatchObject({ state: 'value', value: expect.arrayContaining([{ kind: 'employee', value: expect.any(Number) }]) });
  expect(team.trend).toHaveLength(12);
  expect(team.tiles.exits).toMatchObject({ state: 'value', value: expect.any(Number) });
  const demoOwner = withActor(ctx, { kind: 'user', userId: 'demo-persona:administrator', name: 'Demo administrator' }, ['huvela.insights.explore']);
  const saved = await views(demoOwner, {});
  expect(saved.views).toHaveLength(3);
  expect(saved.pinboards).toHaveLength(1);
  expect((await pinboard(demoOwner, saved.pinboards[0]!.id)).views).toHaveLength(3);
  const demoPlanner = withActor(ctx, { kind: 'user', userId: 'demo-persona:administrator', name: 'Demo administrator' }, [WORKFORCE_VIEW, PLAN_VIEW]);
  const bridge = await workforceBridge(demoPlanner, { scope: { kind: 'organization' }, month: loaded.anchor });
  expect(bridge.rows.filter(row => row.plan !== null)).toEqual(expect.arrayContaining([
    expect.objectContaining({ plan: '1', actual: null, openToHire: null }),
    expect.objectContaining({ plan: '10', actual: null, openToHire: null }),
  ]));
  await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] });
  const metrics = (await metricCatalogue(t.ctx, {})).metrics.filter(item => item.owner === 'people').map(item => item.code);
  expect(metrics).toHaveLength(16);
  const fixtures = await checkMetricFixtures(t.ctx, { on: loaded.anchor, metrics });
  expect(fixtures.filter(fixture => !fixture.matches)).toEqual([]);
  const fixtureAdmin = await accessAdministrator(t);
  const analyst = await t.asUser({ id: 'absence-analyst' }, { permissions: 'all' });
  await seen(analyst);
  const absenceProfile = await createProfile(fixtureAdmin.ctx, { name: 'Absence aggregates', capabilities: ['huvela.insights.view'], dataClasses: ['employment'], aggregateEntitlements: ['huvela.insights.aggregate_absence_health'] });
  await grantAccess(fixtureAdmin.ctx, { userId: 'absence-analyst', profileId: absenceProfile.id, justification: 'Reporting', reason: 'Reporting' });
  const absenceFixtures = await checkMetricFixtures(analyst.ctx, { on: loaded.anchor, metrics: ['insights.absence_rate', 'insights.unplanned_absence_rate'] });
  expect(absenceFixtures).toHaveLength(2);
  expect(absenceFixtures.filter(fixture => !fixture.matches)).toEqual([]);
  expect((await landing(t.ctx, {})).boards).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'hr' })]));
  const executive = await board(t.ctx, 'executive', loaded.anchor);
  const recorded = executive.projections.find(({ metric, method }) => metric === 'people.headcount' && method === 'recorded_future');
  expect(recorded?.series[0]?.cells).toHaveLength(12);
  expect(recorded?.series[0]?.cells).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'projection', value: expect.any(Number) })]));
  const result = await board(t.ctx, 'hr', loaded.anchor);
  expect(result.reconciliation).toMatchObject({ balanced: true });
  expect(result.tiles.filter(tile => tile.kind === 'error')).toEqual([]);
  const headcount = result.tiles.find(tile => tile.key === 'headcount');
  expect(headcount?.kind === 'metric' && headcount.evaluation.cells).toHaveLength(12);
  const absence = result.tiles.find(tile => tile.key === 'absence_rate');
  expect(absence?.kind === 'metric' && absence.evaluation.cells.at(-1)).toMatchObject({ provisional: true });
  const org = { kind: 'organization' } as const;
  const past = LocalDate.addMonths(loaded.anchor, -12);
  const at = await evaluate(t.ctx, { metric: 'people.headcount', scope: org, period: { from: past, to: past }, granularity: 'total' });
  expect(at.cells[0]).toMatchObject({ value: 54 });
  const asKnownAt = t.clock.now();
  const historical = await evaluate(t.ctx, { metric: 'people.headcount', scope: org, period: { from: past, to: past }, granularity: 'total', asKnownAt });
  expect(historical.explanation.knowledge).toEqual({ kind: 'as_known_at', at: asKnownAt });
  expect(historical.cells[0]).toMatchObject({ value: 54 });
  const scoped = await t.asUser({ id: 'scoped-reader' }, { permissions: 'all' });
  const [entity] = await testLegalEntities(t, 1);
  await grantFor(t, scoped, { capabilities: ['huvela.insights.view'], dataClasses: ['employment'], legalEntityIds: [entity!] });
  const query = { metric: 'people.turnover_rate', period: { from: past, to: past }, granularity: 'total', dimensions: ['separation_class'] } as const;
  const scope = { kind: 'legal_entity', id: entity! } as const;
  await expect(evaluate(scoped.ctx, { ...query, scope })).rejects.toMatchObject({ code: 'no_access' });
  const admin = await accessAdministrator(t);
  await seen(scoped);
  const profile = await createProfile(admin.ctx, { name: 'Scoped turnover aggregates', capabilities: ['huvela.insights.view'], dataClasses: [], aggregateEntitlements: ['huvela.insights.aggregate_guarded'] });
  await grantAccess(admin.ctx, { userId: 'scoped-reader', profileId: profile.id, legalEntityIds: [entity!], justification: 'Turnover reporting', reason: 'Turnover reporting' });
  const refreshed = await t.asUser({ id: 'scoped-reader' }, { permissions: 'all' });
  const guarded = await evaluate(refreshed.ctx, { ...query, scope });
  expect(guarded.explanation.disclosure).toEqual({ tier: 'sensitive', minimum: 5 });
  expect(guarded.cells[0]).toMatchObject({ state: 'suppressed', value: null, components: null });
  expect((await evaluate(t.ctx, { ...query, scope: org })).cells[0]).toMatchObject({ state: 'value', value: 0 });
}, 150_000);

it('passes pinned monthly queries and a five-person floor to the baseline evaluator only after close', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] });
  const scopes = [{ scope: { kind: 'organization' }, parent: null }] as const;
  const monthEnd = LocalDate.parse('2026-10-31');
  const result = await computeWorkforceBaseline(t.ctx, {
    monthEnd, scopes,
    async evaluateClosed(ctx, { queries, minimumPopulation }) {
      expect(minimumPopulation).toBe(5);
      expect(queries).toHaveLength(16);
      expect(queries).toContainEqual({ parent: null, query: { metric: 'people.headcount', version: 1, period: { from: '2026-10-01', to: monthEnd }, scope: scopes[0].scope, granularity: 'total' } });
      const results = [];
      for (const { query } of queries) {
        const evaluated = await evaluate(ctx, query);
        results.push({
          ...evaluated,
          cells: evaluated.cells.map(cell => ({ ...cell, state: 'suppressed' as const, reason: 'below_minimum' as const, value: null, components: null })),
          explanation: { ...evaluated.explanation, disclosure: { tier: 'open' as const, minimum: minimumPopulation } },
        });
      }
      return results;
    },
  });
  expect(result.state).toBe('ready');
  const open = await computeWorkforceBaseline(t.ctx, {
    monthEnd: LocalDate.parse('2026-11-30'), scopes,
    async evaluateClosed() { throw new Error('An open month must not be evaluated'); },
  });
  expect(open.state).toBe('not_closed');
});

it('writes exactly one immutable Workforce Baseline for the closed month through due work', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] });
  await discoverWorkforceBaseline(t.ctx, undefined);
  expect((await runDue(t.ctx)).ran).toBe(1);
  await discoverWorkforceBaseline(t.ctx, undefined);
  expect((await runDue(t.ctx)).ran).toBe(0);
  const rows = await t.db.select({ id: analyticsResult.id }).from(analyticsResult).where(eq(analyticsResult.organizationId, t.organization.id));
  expect(rows).toHaveLength(1);
  const result = await openResult(t.ctx, rows[0]!.id);
  expect(result).toMatchObject({ kind: 'baseline', monthEnd: '2026-10-31' });
  expect(result.evaluations).toHaveLength(16);
  expect(result.evaluations.find(item => item.explanation.metric.code === 'people.headcount')).toMatchObject({
    explanation: { disclosure: { minimum: 5 } }, cells: [{ state: 'suppressed', value: null, components: null }],
  });
  await expect(t.db.update(analyticsResult).set({ reason: 'Changed' }).where(eq(analyticsResult.id, result.id))).rejects.toThrow();
});
