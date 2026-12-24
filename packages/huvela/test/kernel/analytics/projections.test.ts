import { afterAll, beforeAll, expect, it } from 'vitest';
import { compose } from '../../../server/composition';
import { ANALYTICS_CAPABILITY, evaluate, freeze, project, registerFactSource, registerMetric, registerProjectionOverlay } from '../../../server/kernel/analytics';
import { registeredFactSources, registeredMetrics } from '../../../server/kernel/analytics/registry';
import { analyticsResult } from '../../../server/kernel/analytics/schema';
import { newId } from '../../../server/kernel/ids';
import { Instant, LocalDate } from '../../../server/kernel/time';
import { createFixtureTables, createTestContext, grantFor, testLegalEntities } from '../../support';
import { analyticsTestSpine, employmentSource, headcount, spineRow, useFakeSpine, worldOf } from './fakes';

const day = LocalDate.parse;
const cleanup: (() => void)[] = [];

beforeAll(async () => {
  compose();
  await createFixtureTables({ analyticsTestSpine });
  cleanup.push(useFakeSpine(), registerFactSource(employmentSource), registerMetric({ code: 'test.headcount', labelKey: 'huvela.test.headcount', definition: headcount }));
});

afterAll(() => cleanup.reverse().forEach(restore => restore()));

it('reads only covered confirmed starts and applied exits, and keeps overlays out of facts and freezes', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [entity, outside] = await testLegalEntities(t, 2);
  const reader = await t.asUser({ id: 'read-projection', name: 'Projection Reader' }, { permissions: 'all' });
  await grantFor(t, reader, { capabilities: [ANALYTICS_CAPABILITY], dataClasses: ['employment', 'directory'], legalEntityIds: [entity!] });
  const world = worldOf(t.organization.id);
  for (const [legalEntityId, from, ending] of [[entity!, day('2026-01-01'), day('2026-12-30')], [entity!, day('2027-01-01'), null], [outside!, day('2026-12-01'), null]] as const) {
    const row = spineRow({ relationshipId: newId(), personId: newId(), legalEntityId, units: [], from, to: ending });
    world.spine.push({ ...row, relationshipStart: from, ending: ending ? { lastDay: ending } : null });
    world.employment.push({ row: { relationship: row.relationshipId, from, to: ending, fte: '1' }, knownFrom: Instant.parse('2026-11-01T00:00:00Z') });
    await t.db.insert(analyticsTestSpine).values({ organizationId: t.organization.id, legalEntityId, personId: row.personId, relationshipId: row.relationshipId });
  }
  const unregister = registerProjectionOverlay({ code: 'test.plan', metric: 'people.headcount', read: async (_ctx, { months }) => new Map([[months[0]!.from, 8]]) });
  const query = { metric: 'people.headcount', scope: { kind: 'legal_entity', id: entity! }, period: { from: day('2026-11-14'), to: day('2026-11-14') }, granularity: 'month' } as const;
  try {
    const projection = await project(reader.ctx, query, 'recorded_future', ['test.plan']);
    expect(projection.series[0]?.cells.slice(0, 2)).toMatchObject([{ kind: 'projection', value: 0 }, { kind: 'projection', value: 1 }]);
    expect(projection.series[0]?.cells).toHaveLength(12);
    expect(projection.series[1]?.cells.slice(0, 2)).toMatchObject([{ kind: 'projection', value: 8 }, { kind: 'projection', value: null }]);
    expect(await t.db.select().from(analyticsResult)).toEqual([]);
    const factQuery = { ...query, metric: 'test.headcount', granularity: 'total' } as const;
    const actual = await evaluate(reader.ctx, factQuery);
    expect(actual.cells[0]?.value).toBe(1);
    const frozen = await freeze(reader.ctx, factQuery, { reason: 'Recorded stock' });
    expect(frozen.evaluations[0]).toMatchObject({ cells: [{ value: 1 }], explanation: { kind: 'fact' } });
    await expect(project(reader.ctx, { ...query, metric: 'people.turnover_rate' }, 'same_period_last_year')).rejects.toMatchObject({ code: 'unsupported' });
  }
  finally {
    unregister();
  }
});

it('allows recorded rows about people but refuses predictions in Fact Sources and person-grain Metric output (ADR 0163)', () => {
  expect(registeredFactSources().length).toBeGreaterThan(0);
  expect(registeredMetrics().length).toBeGreaterThan(0);
  expect(registeredFactSources().every(source => (source.kind ?? 'fact') === 'fact')).toBe(true);
  expect(registeredMetrics().every(metric => metric.versions.every(version => (version.outputGrain ?? 'population') === 'population'))).toBe(true);
  expect(() => registerFactSource({ ...employmentSource, code: 'test.flight_risk', kind: 'prediction' as never })).toThrow(/recorded facts/);
  for (const outputGrain of ['person', 'relationship']) {
    expect(() => registerMetric({ code: 'test.flight_risk', labelKey: 'huvela.test.flight_risk', definition: { ...headcount, outputGrain: outputGrain as never } })).toThrow(/population/);
  }
});
