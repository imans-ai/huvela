import { expect, it } from 'vitest';
import optionsRoute from '../../../server/api/huvela/ui/insights/explore.get';
import exploreRoute from '../../../server/api/huvela/ui/insights/explore.post';
import { confirmDefinitionChange, deleteView, explore, pinboard, savePinboard, saveView, shareView, view, views } from '../../../server/areas/insights';
import { type MetricDefinition, publishMetricVersion, registerDimension, registerFactSource, registerMetric } from '../../../server/kernel/analytics';
import { endGrant } from '../../../server/kernel/access';
import { compose } from '../../../server/composition';
import { newId } from '../../../server/kernel/ids';
import { LocalDate } from '../../../server/kernel/time';
import { TEST_NOW, accessAdministrator, createFixtureTables, createTestContext, grantFor, testLegalEntities } from '../../support';
import { analyticsTestSpine, employmentSource, headcount, spineRow, useFakeSpine, worldOf } from '../../kernel/analytics/fakes';

const query = {
  metrics: ['people.headcount'],
  scope: { kind: 'organization' },
  period: { from: LocalDate.parse('2026-09-01'), to: LocalDate.parse('2026-10-31') },
  granularity: 'month',
  display: 'table',
} as const;

it('explores headcount as a stock at the end of each bucket', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] });
  const result = await explore(t.ctx, query);
  expect(result.series[0]?.current.cells).toMatchObject([
    { bucket: '2026-09', value: 0 },
    { bucket: '2026-10', value: 0 },
  ]);
  const options = await t.request(optionsRoute);
  expect(options).toMatchObject({ status: 200, body: { metrics: expect.arrayContaining([expect.objectContaining({ code: 'people.headcount' })]) } });
  expect(await t.request(exploreRoute, { method: 'POST', body: query })).toMatchObject({ status: 200, body: result });
  const withoutExplorer = await t.asUser({ id: 'no-explorer' }, { permissions: ['huvela.insights.view'] });
  expect(await withoutExplorer.request(exploreRoute, { method: 'POST', body: query })).toMatchObject({ status: 403, body: { code: 'no_permission' } });
});

it('refuses unsupported exploration shapes before returning cells', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const cases: [Partial<typeof query> | Record<string, unknown>, string][] = [
    [{ dimensions: ['unit', 'kind', 'legal_entity'] }, 'huvela.insights.explorer.errors.dimensions'],
    [{ dimensions: ['person'] }, 'huvela.insights.explorer.errors.person'],
    [{ filters: { person_id: ['1'] } }, 'huvela.insights.explorer.errors.person'],
    [{ dimensions: ['race_color'] }, 'huvela.insights.explorer.errors.protected'],
    [{ filters: { ethnicity: ['other'] } }, 'huvela.insights.explorer.errors.protected'],
    [{ filters: { a: ['x'], b: ['x'], c: ['x'], d: ['x'] } }, 'huvela.insights.explorer.errors.filters'],
    [{ dimensions: ['unknown'] }, 'huvela.analytics.errors.dimension_not_allowed'],
    [{ metrics: ['people.headcount', 'people.hires'] }, 'huvela.insights.explorer.errors.grain'],
    [{ aggregation: 'sum' }, 'huvela.insights.explorer.errors.shape'],
    [{ aggregation: 'average', metrics: ['people.turnover_rate'] }, 'huvela.insights.explorer.errors.shape'],
    [{ aggregation: 'ratio', metrics: ['people.turnover_rate'] }, 'huvela.insights.explorer.errors.shape'],
    [{ period: { from: '1900-01-01', to: '2026-10-31' }, compare: 'same_period_last_year' }, 'huvela.insights.explorer.errors.cells'],
    [{ compare: { scope: { kind: 'legal_entity', id: newId() } } }, 'huvela.insights.explorer.errors.comparison_scope'],
  ];
  for (const [overrides, i18nKey] of cases) await expect(explore(t.ctx, { ...query, ...overrides })).rejects.toMatchObject({ i18nKey });
});

it('refuses guarded money, guarded filters, mixed currencies, and periods finer than the actual facts', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['directory', 'employment', 'compensation'] });
  const register = (code: string, definition: MetricDefinition) => registerMetric({ code, definition, labelKey: 'huvela.test.explorer' });
  const measure = (source: string) => ({ source, window: 'in_period', kind: 'sum', column: 'amount' }) as const;
  const monetary = { ...headcount, tier: 'sensitive', capability: 'huvela.people_cost.view', unit: 'money', aggregation: 'sum', additivity: 'additive',
    dimensions: ['currency', 'test.age_band'], filters: ['currency', 'test.age_band'], of: measure('test.explorer_currencies') } as const;
  const dates = { from: LocalDate.parse('2026-07-01'), to: LocalDate.parse('2026-09-30') };
  const unregister = [
    registerDimension({ code: 'test.age_band', version: 1, subject: 'relationship', dataClass: 'personal_identity', tier: 'sensitive', labelKey: 'huvela.test.age_band', supportsAsKnownAt: false, rows: async () => [] }),
    registerFactSource({ ...employmentSource, code: 'test.explorer_currencies', grain: 'event', columns: {
      relationship: { role: 'key', type: 'id', dataClass: 'employment' },
      day: { role: 'date', type: 'date', dataClass: 'employment' },
      currency: { role: 'dimension', type: 'code', dataClass: 'employment' },
      amount: { role: 'quantity', type: 'decimal', dataClass: 'compensation' },
    }, rows: async () => ['BRL', 'EUR'].map(currency => ({ relationship: newId(), currency, day: dates.to, amount: '10' })) }),
    registerFactSource({ ...employmentSource, code: 'test.explorer_quarters', grain: 'period', columns: {
      relationship: { role: 'key', type: 'id', dataClass: 'employment' },
      from: { role: 'from', type: 'date', dataClass: 'employment' },
      to: { role: 'to', type: 'date', dataClass: 'employment' },
      amount: { role: 'quantity', type: 'number', dataClass: 'employment' },
    }, rows: async () => [{ relationship: newId(), ...dates, amount: 3 }] }),
    register('test.explorer_money', monetary),
    register('test.explorer_period', { ...headcount, tier: 'open', aggregation: 'sum', unit: 'hours', additivity: 'additive', of: measure('test.explorer_quarters'), dimensions: ['test.age_band'], filters: ['test.age_band'] }),
  ];
  try {
    await expect(explore(t.ctx, { ...query, metrics: ['test.explorer_money'], dimensions: ['test.age_band'] })).rejects.toMatchObject({ i18nKey: 'huvela.analytics.errors.guarded_metric' });
    await expect(explore(t.ctx, { ...query, metrics: ['test.explorer_period'], filters: { 'test.age_band': ['18_to_24'] } })).rejects.toMatchObject({ i18nKey: 'huvela.insights.explorer.errors.open_filters' });
    await expect(explore(t.ctx, { ...query, metrics: ['test.explorer_money'] })).rejects.toMatchObject({ i18nKey: 'huvela.analytics.reasons.currency_mix' });
    await expect(explore(t.ctx, { ...query, metrics: ['test.explorer_period'], period: dates })).rejects.toMatchObject({ i18nKey: 'huvela.analytics.errors.finer_than_source' });
  }
  finally {
    for (const restore of unregister.reverse()) restore();
  }
});

it('re-evaluates shared views with current profile membership and the viewer’s population, then pauses across a breaking version', async () => {
  compose();
  await createFixtureTables({ analyticsTestSpine });
  const unregister = [useFakeSpine(), registerFactSource(employmentSource), registerMetric({ code: 'test.explorer_stock', labelKey: 'huvela.test.stock', definition: headcount })];
  try {
    const t = await createTestContext({ permissions: 'all' });
    const viewer = await t.asUser({ id: 'explorer-reader' }, { permissions: 'all' });
    const [inside, outside] = await testLegalEntities(t, 2);
    const day = query.period.from;
    const known = worldOf(t.organization.id);
    for (const legalEntityId of [inside!, outside!]) {
      const relationshipId = newId();
      const personId = newId();
      known.spine.push(spineRow({ relationshipId, personId, legalEntityId, units: [], from: day }));
      known.employment.push({ row: { relationship: relationshipId, from: day, to: null, fte: '1' }, knownFrom: TEST_NOW });
      await t.db.insert(analyticsTestSpine).values({ organizationId: t.organization.id, legalEntityId, relationshipId, personId });
    }
    await grantFor(t, t, { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'] });
    const grant = await grantFor(t, viewer, { capabilities: ['huvela.insights.view'], dataClasses: ['employment', 'directory'], legalEntityIds: [inside!] });
    const input = { ...query, metrics: ['test.explorer_stock'] };
    const saved = await saveView(t.ctx, { title: 'Monthly stock', query: input });
    const another = await saveView(t.ctx, { title: 'Legal entities', query: { ...input, dimensions: ['legal_entity'] } });
    const board = await savePinboard(t.ctx, { title: 'Workforce', viewIds: [another.id, saved.id] });
    expect((await pinboard(t.ctx, board.id)).views.map(({ id }) => id)).toEqual([another.id, saved.id]);
    await expect(view(viewer.ctx, saved.id)).rejects.toMatchObject({ code: 'not_found' });
    const shared = await shareView(t.ctx, { id: saved.id, targets: [{ kind: 'profile', target: grant.profile.key }] });
    expect((await views(viewer.ctx, {})).views).toMatchObject([{ id: saved.id, owned: false }]);
    expect((await view(t.ctx, saved.id)).evaluation?.series[0]?.current.cells[0]?.value).toBe(2);
    expect((await view(viewer.ctx, saved.id)).evaluation?.series[0]?.current.cells[0]?.value).toBe(1);

    unregister.push(publishMetricVersion('test.explorer_stock', { ...headcount, version: 2 }));
    expect(await view(viewer.ctx, saved.id)).toMatchObject({ state: 'ok', definitions: { 'test.explorer_stock': 2 } });
    unregister.push(publishMetricVersion('test.explorer_stock', { ...headcount, version: 3, change: 'breaking' }));
    unregister.push(publishMetricVersion('test.explorer_stock', { ...headcount, version: 4 }));
    const confirmation = { id: saved.id, definitions: { 'test.explorer_stock': 4 } };
    expect(await view(viewer.ctx, saved.id)).toMatchObject({ state: 'needs_review', evaluation: null });
    await expect(confirmDefinitionChange(viewer.ctx, confirmation)).rejects.toMatchObject({ code: 'not_found' });
    await expect(confirmDefinitionChange(t.ctx, { ...confirmation, definitions: { 'test.explorer_stock': 3 } })).rejects.toMatchObject({ code: 'invalid_input' });
    await confirmDefinitionChange(t.ctx, confirmation, { expectedVersion: shared.version });
    expect((await view(viewer.ctx, saved.id)).evaluation?.series[0]?.current.cells[0]?.value).toBe(1);
    await endGrant((await accessAdministrator(t)).ctx, { id: grant.id, reason: 'No longer on this team' });
    await expect(view(viewer.ctx, saved.id)).rejects.toMatchObject({ code: 'not_found' });
    await deleteView(t.ctx, { id: saved.id });
    expect((await pinboard(t.ctx, board.id)).views.map(({ id }) => id)).toEqual([another.id]);
  }
  finally {
    for (const restore of unregister.reverse()) restore();
  }
});
