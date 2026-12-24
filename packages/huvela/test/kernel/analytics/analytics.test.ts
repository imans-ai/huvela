/**
 * The `analytics` kernel module through its entry point (ADR 0160), over fake sources
 * (`./fakes.ts`): registration refuses the classes that never enter analytics, a dependant as a
 * subject and a Definition whose parts disagree; versions are immutable; `evaluate` counts only the
 * viewer's population, buckets time, recomputes ratios from summed components (and the Explanation
 * gives every value back), suppresses through `disclosure`, marks provisional and pre-cutover
 * cells, reads "as known at" only where every source can, refuses more than 2,000 cells and gives
 * `timeout` cells past the time limit; the cache is invalidated by a data-version bump and by a
 * changed Access Signature; a Metric whose fixture does not match is reported; Boards evaluate tile
 * by tile.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ANALYTICS_CAPABILITY, type Evaluation, type FactSourceRegistration, type MetricDefinition, type SpineRow, bumpDataVersion, catalogue, checkMetricFixtures, dataVersion, definition, evaluate,
  evaluateBoard, expireAnalytics, export as exportAnalytics, freeze, openResult, publishMetricVersion, queryLog, queryLogPage, queryLogPageInput, recompute, registerBoard, registerDimension, registerFactSource, registerMetric, registerReleasedCells, registerSpine,
} from '../../../server/kernel/analytics';
import { createProfile, endGrant, grantAccess } from '../../../server/kernel/access';
import { swapSpine } from '../../../server/kernel/analytics/registry';
import { compose } from '../../../server/composition';
import { defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, accessAdministrator, createFixtureTables, createTestContext, grantFor, recordTestAuditEvent, seen, testLegalEntities } from '../../support';
import {
  analyticsTestSpine, employmentSource, exitsSource, fakeSpine, headcount, smallTeams, spineRow, turnover, useFakeSpine, worldOf,
} from './fakes';

const day = (text: string) => LocalDate.parse(text);
const START = day('2025-01-01');
const MONTHS = { from: day('2026-07-01'), to: day('2026-10-31') };

const perFile: (() => void)[] = [];

beforeAll(async () => {
  // The composition registers people's Population Spine; the fake takes its place after it.
  compose();
  await createFixtureTables({ analyticsTestSpine });
  perFile.push(
    useFakeSpine(),
    registerFactSource(employmentSource),
    registerFactSource(exitsSource),
    registerMetric({ code: 'test.headcount', labelKey: 'huvela.test.headcount', definition: headcount }),
    registerMetric({ code: 'test.turnover_rate', labelKey: 'huvela.test.turnover_rate', definition: turnover }),
    registerMetric({ code: 'test.small_teams', labelKey: 'huvela.test.small_teams', definition: smallTeams }),
  );
});

afterAll(() => {
  while (perFile.length > 0) perFile.pop()!();
});

/** Writes facts the way an owner's command does, raising the sources' data version. */
const writeFacts = defineCommand('test.writeAnalyticsFacts', async (ctx, input: { sources: string[] }) => {
  await bumpDataVersion(ctx, { sources: input.sources });
  await recordTestAuditEvent(ctx);
  return {};
});

interface Arranged {
  readonly t: TestContext;
  readonly clock: ReturnType<typeof manualClock>;
  readonly viewer: TestContext;
  readonly entities: { readonly a: Id; readonly b: Id };
  readonly world: ReturnType<typeof worldOf>;
  add(input: { legalEntity: 'a' | 'b'; unit: string; from?: LocalDate; to?: LocalDate | null; knownFrom?: Instant; restricted?: boolean }): Promise<SpineRow>;
}

/**
 * An Organization with two Legal Entities: five people in the first (three in unit `u-a`, two in
 * `u-b`), two in the second (`u-c`), one of whom left on 31 August 2026 (voluntary). The viewer
 * holds the engine's capability over everyone with `directory` and `employment`.
 */
async function arrange(): Promise<Arranged> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  const [first, second] = await testLegalEntities(t, 2);
  const entities = { a: first!, b: second! };
  const world = worldOf(t.organization.id);
  const add: Arranged['add'] = async (input) => {
    const row = spineRow({
      relationshipId: newId(),
      personId: newId(),
      legalEntityId: entities[input.legalEntity],
      units: ['root', input.unit],
      from: input.from ?? START,
      to: input.to ?? null,
      ...(input.restricted === undefined ? {} : { restricted: input.restricted }),
    });
    await t.db.insert(analyticsTestSpine).values({ organizationId: t.organization.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });
    world.spine.push(row);
    world.employment.push({ row: { relationship: row.relationshipId, from: row.from, to: row.to, fte: '1' }, knownFrom: input.knownFrom ?? Instant.parse('2025-01-01T00:00:00.000Z') });
    return row;
  };
  for (const unit of ['u-a', 'u-a', 'u-a', 'u-b', 'u-b']) await add({ legalEntity: 'a', unit });
  const leaver = await add({ legalEntity: 'b', unit: 'u-c', to: day('2026-08-31') });
  world.exits.push({ row: { relationship: leaver.relationshipId, last_day: '2026-08-31', separation_class: 'voluntary' }, knownFrom: Instant.parse('2026-09-01T00:00:00.000Z') });
  await add({ legalEntity: 'b', unit: 'u-c' });
  const viewer = await t.asUser({ id: 'viewer', name: 'Analista de Pessoas' }, { permissions: 'all' });
  await grantFor(t, viewer, { capabilities: [ANALYTICS_CAPABILITY], dataClasses: ['directory', 'employment'] });
  return { t, clock, viewer, entities, world, add };
}

const total = (evaluation: Pick<Evaluation, 'cells'>, bucket: string) => evaluation.cells.find(cell => cell.bucket === bucket && Object.keys(cell.coordinates).length === 0)!;
const byCoordinate = (evaluation: Pick<Evaluation, 'cells'>, bucket: string, code: string, value: string) => evaluation.cells.find(cell => cell.bucket === bucket && cell.coordinates[code] === value)!;
const totals = (evaluation: Pick<Evaluation, 'cells'>) => evaluation.cells.filter(cell => Object.keys(cell.coordinates).length === 0).map(cell => [cell.bucket, cell.value]);

const headcountOf = (user: TestContext, extra: Partial<Parameters<typeof evaluate>[1]> = {}) =>
  evaluate(user.ctx, { metric: 'test.headcount', period: MONTHS, granularity: 'month', scope: { kind: 'organization' }, ...extra });

it('logs cache hits and refusals and freezes only the evaluated result, which must still be covered', async () => {
  const a = await arrange();
  const query = { metric: 'test.headcount', period: MONTHS, granularity: 'month', scope: { kind: 'organization' } } as const;
  const reader = await a.t.asUser({ id: 'freeze-reader' }, { permissions: 'all' });
  const grant = await grantFor(a.t, reader, { capabilities: [ANALYTICS_CAPABILITY], dataClasses: ['employment', 'directory'] });
  await evaluate(reader.ctx, query);
  await evaluate(reader.ctx, query);
  const frozen = await freeze(reader.ctx, query, { reason: 'Board record' });
  expect(frozen.queries[0]).toMatchObject({ metric: query.metric, version: 1 });
  expect(frozen.evaluations[0]?.cells.map(cell => cell.value)).toEqual([7, 7, 6, 6]);
  await a.add({ legalEntity: 'a', unit: 'u-a' });
  await writeFacts(a.t.ctx, { sources: [employmentSource.code] });
  expect(await openResult(a.viewer.ctx, frozen.id)).toEqual(frozen);
  const admin = await accessAdministrator(a.t);
  await endGrant(admin.ctx, { id: grant.id, reason: 'Scope removed' });
  const renewed = await a.t.asUser({ id: 'freeze-reader' }, { permissions: 'all' });
  await expect(openResult(renewed.ctx, frozen.id)).rejects.toMatchObject({ code: 'no_access' });
  await expect(evaluate(renewed.ctx, query)).rejects.toMatchObject({ code: 'no_access' });
  const { csv, result } = await exportAnalytics(a.viewer.ctx, query);
  expect(result.kind).toBe('export');
  expect(csv).toContain('"value","8"');
  const log = await queryLog(a.t.ctx, { metric: query.metric });
  expect(log.map(row => row.kind).sort()).toEqual(['evaluate', 'evaluate', 'evaluate', 'export', 'refusal', 'refusal', 'release_read']);
  expect(log.find(row => row.kind === 'export')).toMatchObject({ cellsReturned: 4, cellsSuppressed: 0, actorId: 'viewer', version: 1 });
  const noAudit = await a.t.asUser({ id: 'no-audit' }, { permissions: [] });
  await expect(queryLog(noAudit.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  await expect(queryLogPage(noAudit.ctx, queryLogPageInput.parse({}))).rejects.toMatchObject({ code: 'no_permission' });
  const first = await queryLogPage(a.t.ctx, queryLogPageInput.parse({ kind: 'evaluate,export', q: query.metric.toUpperCase(), pageSize: '1' }));
  const second = await queryLogPage(a.t.ctx, queryLogPageInput.parse({ kind: 'evaluate,export', q: query.metric, pageSize: '1', page: '2' }));
  expect(first).toMatchObject({ page: 1, pageSize: 1, total: 4, items: [{ metric: query.metric, metricLabelKey: 'huvela.test.headcount' }] });
  expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
  expect(first.items[0]).not.toHaveProperty('organizationId');
  expect(first.items[0]).not.toHaveProperty('values');
});

it('requires a single covering entitlement for sensitive money and refuses a Guarded Dimension against it', async () => {
  const a = await arrange();
  a.world.closedThrough = day('2026-10-31');
  const capability = 'huvela.people_cost.view';
  const source: FactSourceRegistration = {
    ...employmentSource, code: 'test.pay',
    columns: { ...employmentSource.columns, fte: { ...employmentSource.columns.fte!, dataClass: 'compensation' } },
  };
  const removal = [
    registerFactSource(source),
    registerDimension({ code: 'test.age_band', version: 1, subject: 'relationship', dataClass: 'personal_identity', tier: 'sensitive', labelKey: 'huvela.test.age_band', supportsAsKnownAt: false, rows: async () => [] }),
    registerMetric({ code: 'test.pay', labelKey: 'huvela.test.pay', definition: {
      ...headcount, tier: 'sensitive', capability, unit: 'money', aggregation: 'sum', dimensions: ['unit', 'test.age_band'], filters: [],
      of: { source: source.code, window: 'reference_date', kind: 'sum', column: 'fte' },
    } }),
  ];
  try {
    const query = { metric: 'test.pay', period: { from: day('2026-07-01'), to: day('2026-07-31') }, granularity: 'total', scope: { kind: 'organization' } } as const;
    await expect(evaluate(a.viewer.ctx, query)).rejects.toMatchObject({ code: 'no_access' });
    await expect(evaluate(a.viewer.ctx, { ...query, dimensions: ['test.age_band'] })).rejects.toMatchObject({ i18nKey: 'huvela.analytics.errors.guarded_metric' });
    const analyst = await a.t.asUser({ id: 'aggregate-pay' }, { permissions: 'all' });
    const admin = await accessAdministrator(a.t);
    await seen(analyst);
    const profile = await createProfile(admin.ctx, { name: 'Cost aggregate', capabilities: [ANALYTICS_CAPABILITY], dataClasses: [], aggregateEntitlements: [capability] });
    await grantAccess(admin.ctx, { userId: 'aggregate-pay', profileId: profile.id, justification: 'Cost totals only', reason: 'Cost reporting' });
    const current = await a.t.asUser({ id: 'aggregate-pay' }, { permissions: 'all' });
    const result = await evaluate(current.ctx, { ...query, dimensions: ['unit'] });
    expect(total(result, 'total')).toMatchObject({ value: 7 });
    expect(result.cells.filter(cell => 'unit' in cell.coordinates).every(cell => cell.state === 'suppressed' && cell.components === null)).toBe(true);
  }
  finally {
    for (const remove of removal) remove();
  }
});

it('expires the Query Log after twelve months and ordinary Results after twenty-four', async () => {
  const a = await arrange();
  const query = { metric: 'test.headcount', period: MONTHS, granularity: 'month', scope: { kind: 'organization' } } as const;
  const result = await freeze(a.viewer.ctx, query, { reason: 'Retention example' });
  a.clock.set(Instant.parse('2027-11-15T12:00:00Z'));
  await expireAnalytics(a.t.ctx, undefined);
  expect(await queryLog(a.t.ctx, { metric: query.metric })).toEqual([]);
  expect(await openResult(a.viewer.ctx, result.id)).toEqual(result);
  a.clock.set(Instant.parse('2028-11-15T12:00:00Z'));
  await expireAnalytics(a.t.ctx, undefined);
  await expect(openResult(a.viewer.ctx, result.id)).rejects.toMatchObject({ code: 'not_found' });
});

describe('registration', () => {
  const column = (dataClass: string) => ({ ...employmentSource, code: `test.refused_${dataClass}`, columns: { ...employmentSource.columns, extra: { role: 'dimension', type: 'code', dataClass } } }) as FactSourceRegistration;

  it.each(['protected', 'health_clinical', 'whistleblowing_identity', 'disciplinary', 'talent'])('refuses a Fact Source column of class %s', (dataClass) => {
    expect(() => registerFactSource(column(dataClass))).toThrow(/never enters analytics/);
  });

  it('refuses a dependant as a subject, a Dimension Source or a spine of a refused class, and a code twice', () => {
    expect(() => registerFactSource({ ...employmentSource, code: 'test.dependants', subject: 'dependant' as never })).toThrow(/never a dependant/);
    expect(() => registerDimension({ code: 'test.potential', version: 1, subject: 'relationship', dataClass: 'talent', tier: 'open', labelKey: 'huvela.test.potential', supportsAsKnownAt: false, rows: async () => [] }))
      .toThrow(/never enters analytics/);
    expect(() => swapSpine({ ...fakeSpine, dimensions: { diagnosis: { dataClass: 'health_clinical', labelKey: 'huvela.test.diagnosis' } } })).toThrow(/never enters analytics/);
    expect(() => registerSpine({ ...fakeSpine, code: 'test.second_spine' })).toThrow(/registered twice/);
    expect(() => registerFactSource(employmentSource)).toThrow(/registered twice/);
    expect(() => registerFactSource({ ...employmentSource, code: 'NotACode' })).toThrow(/module folder/);
  });

  it('refuses a Definition whose aggregation, window and additivity disagree', () => {
    const define = (definition: MetricDefinition) => () => registerMetric({ code: 'test.broken', labelKey: 'huvela.test.broken', definition });
    expect(define({ ...headcount, additivity: 'additive' })).toThrow(/semi_additive_time/);
    expect(define({ ...turnover, additivity: 'additive' })).toThrow(/non_additive/);
    expect(define({ ...turnover, denominator: { source: 'test.employment', window: 'reference_date', kind: 'rows' } })).toThrow(/exposure/);
    expect(define({ ...headcount, aggregation: 'ratio' })).toThrow(/numerator and a denominator/);
    expect(define({ ...headcount, filters: ['unknown'] })).toThrow(/not one of its dimensions/);
    expect(define({ ...headcount, tier: 'sensitive' })).toThrow(/Aggregate Entitlement/);
    expect(define({ ...headcount, version: 2 })).toThrow(/starts at version 1/);
  });

  it('publishes immutable versions in order, and evaluates the one asked', async () => {
    const remove = [registerMetric({ code: 'test.versioned', labelKey: 'huvela.test.versioned', definition: headcount })];
    try {
      expect(() => publishMetricVersion('test.versioned', { ...headcount, version: 3 })).toThrow(/next Definition is version 2/);
      expect(() => publishMetricVersion('test.unknown', { ...headcount, version: 2 })).toThrow(/not registered/);
      remove.push(publishMetricVersion('test.versioned', { ...headcount, version: 2, change: 'breaking', of: { source: 'test.employment', window: 'reference_date', kind: 'sum', column: 'fte' }, aggregation: 'sum' }));
      const a = await arrange();
      const latest = await evaluate(a.viewer.ctx, { metric: 'test.versioned', period: { from: MONTHS.to, to: MONTHS.to }, granularity: 'total', scope: { kind: 'organization' } });
      expect(latest.explanation.metric).toMatchObject({ version: 2, change: 'breaking' });
      expect(total(latest, 'total').value).toBe(6);
      const first = await evaluate(a.viewer.ctx, { metric: 'test.versioned', version: 1, period: { from: MONTHS.to, to: MONTHS.to }, granularity: 'total', scope: { kind: 'organization' } });
      expect(first.explanation.metric.version).toBe(1);
      const view = await definition(a.viewer.ctx, { metric: 'test.versioned' });
      expect(view.versions.map(item => [item.version, item.change])).toEqual([[1, 'compatible'], [2, 'breaking']]);
      expect((await definition(a.viewer.ctx, { metric: 'test.versioned', version: 1 })).aggregation).toBe('count');
      await expect(definition(a.viewer.ctx, { metric: 'test.versioned', version: 4 })).rejects.toMatchObject({ code: 'not_found' });
    }
    finally {
      while (remove.length > 0) remove.pop()!();
    }
  });
});

describe('evaluate', () => {
  it('buckets a stock by month and breaks it down, every cell explained', async () => {
    const a = await arrange();
    const result = await headcountOf(a.viewer, { dimensions: ['legal_entity'] });
    expect(totals(result)).toEqual([['2026-07', 7], ['2026-08', 7], ['2026-09', 6], ['2026-10', 6]]);
    expect(byCoordinate(result, '2026-10', 'legal_entity', a.entities.a).value).toBe(5);
    expect(byCoordinate(result, '2026-10', 'legal_entity', a.entities.b).value).toBe(1);
    expect(result.explanation).toMatchObject({
      metric: { code: 'test.headcount', version: 1, formulaKey: 'huvela.test.formula' },
      formula: { aggregation: 'count', numerator: { source: 'test.employment', sourceVersion: 1, window: 'reference_date' }, denominator: null },
      referenceDate: 'bucket_end',
      knowledge: { kind: 'current' },
      scope: { scope: { kind: 'organization' }, limitedToAccess: true },
      dimensions: [{ code: 'legal_entity', from: 'spine', parts: ['numerator'] }],
      spine: { code: 'test.spine', version: 1 },
      sources: [{ code: 'test.employment', version: 1, grain: 'interval' }],
      disclosure: { tier: 'open', minimum: null },
      kind: 'fact',
    });
    expect(result.compare).toBeNull();
  });

  it('counts only the viewer\'s population, and says so without saying by how much', async () => {
    const a = await arrange();
    const narrow = await a.t.asUser({ id: 'narrow', name: 'Analista Paulista' }, { permissions: 'all' });
    await grantFor(a.t, narrow, { capabilities: [ANALYTICS_CAPABILITY], dataClasses: ['directory', 'employment'], legalEntityIds: [a.entities.a] });
    const result = await headcountOf(narrow);
    expect(totals(result)).toEqual([['2026-07', 5], ['2026-08', 5], ['2026-09', 5], ['2026-10', 5]]);
    expect(result.explanation.scope).toEqual({ scope: { kind: 'organization' }, limitedToAccess: true });
    expect(JSON.stringify(result)).not.toContain(a.entities.b);
  });

  it('is refused without the engine\'s capability, and without a Grant carrying the facts\' classes', async () => {
    const a = await arrange();
    const none = await a.t.asUser({ id: 'nobody' }, { permissions: [] });
    await expect(headcountOf(none)).rejects.toMatchObject({ code: 'no_permission' });
    const directoryOnly = await a.t.asUser({ id: 'directory-only' }, { permissions: 'all' });
    await grantFor(a.t, directoryOnly, { capabilities: [ANALYTICS_CAPABILITY], dataClasses: ['directory'] });
    await expect(headcountOf(directoryOnly)).rejects.toMatchObject({ code: 'no_access', i18nKey: 'huvela.access.errors.aggregate_not_covered' });
  });

  it('keeps the scope, the filters and the Metric\'s fixed conditions', async () => {
    const a = await arrange();
    expect(total(await headcountOf(a.viewer, { scope: { kind: 'unit', id: 'u-b' } }), '2026-10').value).toBe(2);
    expect(total(await headcountOf(a.viewer, { scope: { kind: 'legal_entity', id: a.entities.b } }), '2026-07').value).toBe(2);
    expect(total(await headcountOf(a.viewer, { filters: { kind: ['apprentice'] } }), '2026-10').value).toBe(0);
  });

  it('refuses what the Definition does not declare', async () => {
    const a = await arrange();
    await expect(headcountOf(a.viewer, { dimensions: ['separation_class'] })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.analytics.errors.dimension_not_allowed' });
    await expect(headcountOf(a.viewer, { dimensions: ['legal_entity', 'unit', 'kind'] })).rejects.toMatchObject({ i18nKey: 'huvela.analytics.errors.too_many_dimensions' });
    await expect(headcountOf(a.viewer, { filters: { unit: ['u-a'] } })).rejects.toMatchObject({ i18nKey: 'huvela.analytics.errors.filter_not_allowed' });
    await expect(headcountOf(a.viewer, { period: { from: MONTHS.to, to: MONTHS.from } })).rejects.toMatchObject({ i18nKey: 'huvela.analytics.errors.period' });
    await expect(headcountOf(a.viewer, { metric: 'test.nothing' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('recomputes a rate from summed components, and the Explanation gives every value back', async () => {
    const a = await arrange();
    const period = { from: day('2026-01-01'), to: day('2026-10-31') };
    const result = await evaluate(a.viewer.ctx, { metric: 'test.turnover_rate', period, granularity: 'total', scope: { kind: 'organization' }, dimensions: ['legal_entity'] });
    const all = total(result, 'total');
    // Six people the whole 304 days, the leaver 243 days; one exit.
    expect(all.components).toEqual({ numerator: 1, denominator: 6 * 304 + 243, days: 304 });
    expect(all.value).toBeCloseTo((1 / ((6 * 304 + 243) / 304)) * 100, 6);
    for (const cell of result.cells.filter(item => item.state === 'value')) {
      expect(recompute(result.explanation.formula, cell.components!)).toBe(cell.value);
    }
    expect(byCoordinate(result, 'total', 'legal_entity', a.entities.a).value).toBe(0);
    const voluntary = await evaluate(a.viewer.ctx, { metric: 'test.turnover_rate', period, granularity: 'total', scope: { kind: 'organization' }, dimensions: ['separation_class'] });
    expect(byCoordinate(voluntary, 'total', 'separation_class', 'voluntary').components).toEqual(all.components);
    expect(voluntary.explanation.dimensions).toEqual([{ code: 'separation_class', from: 'test.exits', labelKey: 'huvela.test.separation_class', parts: ['numerator'] }]);
  });

  it('gives a rate over nobody no value', async () => {
    const a = await arrange();
    const result = await evaluate(a.viewer.ctx, { metric: 'test.turnover_rate', period: MONTHS, granularity: 'total', scope: { kind: 'unit', id: 'u-elsewhere' } });
    expect(total(result, 'total')).toMatchObject({ state: 'not_applicable', value: null, reason: 'zero_denominator', components: null });
  });

  it('compares with the previous period', async () => {
    const a = await arrange();
    const result = await headcountOf(a.viewer, { period: { from: day('2026-09-01'), to: day('2026-10-31') }, compare: 'previous_period' });
    expect(result.compare?.period).toEqual({ from: day('2026-07-01'), to: day('2026-08-31') });
    expect(totals(result.compare!)).toEqual([['2026-07', 7], ['2026-08', 7]]);
  });
});

describe('disclosure, closure and coverage', () => {
  it('suppresses a cell below the Metric\'s minimum through `disclosure`, without its components', async () => {
    const a = await arrange();
    const result = await evaluate(a.viewer.ctx, { metric: 'test.small_teams', period: { from: MONTHS.to, to: MONTHS.to }, granularity: 'total', scope: { kind: 'organization' }, dimensions: ['unit'] });
    expect(byCoordinate(result, 'total', 'unit', 'u-a')).toMatchObject({ state: 'value', value: 3 });
    for (const unit of ['u-b', 'u-c']) {
      expect(byCoordinate(result, 'total', 'unit', unit)).toMatchObject({ state: 'suppressed', value: null, reason: 'below_minimum', components: null });
    }
    expect(total(result, 'total')).toMatchObject({ state: 'value', value: 6 });
    expect(result.explanation.disclosure).toEqual({ tier: 'open', minimum: 3 });
  });

  it('marks cells after a source\'s closure provisional', async () => {
    const a = await arrange();
    a.world.closedThrough = day('2026-09-30');
    const result = await headcountOf(a.viewer);
    expect(result.cells.filter(cell => Object.keys(cell.coordinates).length === 0).map(cell => [cell.bucket, cell.provisional]))
      .toEqual([['2026-07', false], ['2026-08', false], ['2026-09', false], ['2026-10', true]]);
    expect(result.explanation.provisional).toBe(true);
    expect(result.explanation.sources[0]?.closedThrough).toBe('2026-09-30');
  });

  it('gives no value before a source\'s history is complete, never a zero', async () => {
    const a = await arrange();
    a.world.closedThrough = day('2026-10-31');
    a.world.completeSince = day('2026-08-01');
    const result = await headcountOf(a.viewer);
    expect(total(result, '2026-07')).toMatchObject({ state: 'unavailable', value: null, reason: 'before_cutover' });
    expect(total(result, '2026-08')).toMatchObject({ state: 'value', value: 7, provisional: false });
  });

  it('reads the facts as known at an instant, only where every source can', async () => {
    const a = await arrange();
    await a.add({ legalEntity: 'a', unit: 'u-a', from: day('2026-06-01'), knownFrom: Instant.parse('2026-10-20T12:00:00.000Z') });
    expect(total(await headcountOf(a.viewer), '2026-07').value).toBe(8);
    const earlier = await headcountOf(a.viewer, { asKnownAt: Instant.parse('2026-10-01T00:00:00.000Z') });
    expect(total(earlier, '2026-07').value).toBe(7);
    expect(earlier.explanation.knowledge).toEqual({ kind: 'as_known_at', at: '2026-10-01T00:00:00.000Z' });
    await expect(evaluate(a.viewer.ctx, { metric: 'test.turnover_rate', period: MONTHS, granularity: 'total', scope: { kind: 'organization' }, asKnownAt: TEST_NOW }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.analytics.errors.as_known_at_unsupported' });
  });

  it('counts a retained-restricted record in an open-tier Metric whose sources allow it', async () => {
    const a = await arrange();
    await a.add({ legalEntity: 'a', unit: 'u-a', restricted: true });
    expect(total(await headcountOf(a.viewer), '2026-10').value).toBe(7);
  });
});

describe('the result cache', () => {
  it('serves the same query again, and reads again after a data-version bump', async () => {
    const a = await arrange();
    const first = await headcountOf(a.viewer);
    expect(a.world.reads).toBe(1);
    expect(await headcountOf(a.viewer)).toEqual(first);
    expect(a.world.reads).toBe(1);
    // A fact written without raising the version is not seen until something else changes.
    await a.add({ legalEntity: 'a', unit: 'u-a' });
    expect(total(await headcountOf(a.viewer), '2026-10').value).toBe(6);
    await writeFacts(a.t.ctx, { sources: ['test.employment'] });
    expect(await dataVersion(a.viewer.ctx, { sources: ['test.employment', 'test.spine'] })).toEqual({ 'test.employment': 1, 'test.spine': 0 });
    expect(total(await headcountOf(a.viewer), '2026-10').value).toBe(7);
    expect(a.world.reads).toBe(2);
  });

  it('reads again when the viewer\'s Access Signature changes', async () => {
    const a = await arrange();
    await headcountOf(a.viewer);
    await headcountOf(a.viewer);
    expect(a.world.reads).toBe(1);
    await grantFor(a.t, a.viewer, { capabilities: ['huvela.people.view'], dataClasses: ['directory'] });
    await headcountOf(a.viewer);
    expect(a.world.reads).toBe(2);
  });
});

describe('limits', () => {
  it('refuses more than 2,000 cells', async () => {
    const a = await arrange();
    for (let index = 0; index < 1000; index += 1) await a.add({ legalEntity: 'a', unit: `u-${index}` });
    await expect(headcountOf(a.viewer, { dimensions: ['unit'], period: { from: day('2026-09-01'), to: day('2026-10-31') } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.analytics.errors.too_many_cells' });
    const one = await headcountOf(a.viewer, { dimensions: ['unit'], period: { from: MONTHS.to, to: MONTHS.to }, granularity: 'total' });
    expect(one.cells.length).toBeLessThanOrEqual(2000);
  }, 60_000);

  it('gives `timeout` cells when the sources take longer than the limit, and keeps nothing', async () => {
    const a = await arrange();
    a.world.slow = { clock: a.clock, seconds: 11 };
    const slow = await headcountOf(a.viewer);
    expect(slow.cells.map(cell => [cell.bucket, cell.state, cell.value, cell.reason])).toEqual(['2026-07', '2026-08', '2026-09', '2026-10'].map(bucket => [bucket, 'timeout', null, 'timeout']));
    a.world.slow = null;
    expect(totals(await headcountOf(a.viewer))).toEqual([['2026-07', 7], ['2026-08', 7], ['2026-09', 6], ['2026-10', 6]]);
  });

  it('reads a sensitive Metric without an entitlement when a Grant covers every underlying class', async () => {
    const remove = registerMetric({ code: 'test.cost', labelKey: 'huvela.test.cost', definition: { ...headcount, tier: 'sensitive', capability: 'huvela.people_cost.view' } });
    try {
      const a = await arrange();
      const result = await evaluate(a.viewer.ctx, { metric: 'test.cost', period: MONTHS, granularity: 'month', scope: { kind: 'organization' } });
      expect(totals(result)).toEqual([['2026-07', 7], ['2026-08', 7], ['2026-09', 6], ['2026-10', 6]]);
    }
    finally {
      remove();
    }
  });
});

describe('fixtures, the catalogue and Boards', () => {
  it('reports a Metric whose fixture does not match the data', async () => {
    const remove = registerMetric({ code: 'test.wrong_fixture', labelKey: 'huvela.test.wrong_fixture', definition: { ...headcount, fixture: { query: headcount.fixture.query, expected: 99 } } });
    try {
      const a = await arrange();
      const checks = await checkMetricFixtures(a.viewer.ctx, { on: MONTHS.to, metrics: ['test.headcount', 'test.wrong_fixture'] });
      expect(checks).toEqual([
        { metric: 'test.headcount', version: 1, expected: 6, actual: 6, matches: true },
        { metric: 'test.wrong_fixture', version: 1, expected: 99, actual: 6, matches: false },
      ]);
    }
    finally {
      remove();
    }
  });

  it('lists every Metric with its owner, formula and versions, and the Released Cells', async () => {
    const remove = registerReleasedCells({ code: 'test.released', labelKey: 'huvela.test.released', permission: 'huvela.insights.view', read: async () => ({ ruleKey: 'huvela.test.rule', releasedAt: null, cells: [] }) });
    try {
      const a = await arrange();
      const listed = await catalogue(a.viewer.ctx, {});
      expect(listed.metrics.find(item => item.code === 'test.turnover_rate')).toMatchObject({
        owner: 'test',
        aggregation: 'rate_over_exposure',
        scale: 100,
        tier: 'open',
        sources: ['test.exits', 'test.employment'],
        versions: [{ version: 1, change: 'compatible', changelogKey: 'huvela.test.changelog' }],
      });
      expect(listed.releasedCells).toContainEqual({ code: 'test.released', owner: 'test', labelKey: 'huvela.test.released' });
    }
    finally {
      remove();
    }
  });

  it('evaluates a Board tile by tile: a tile that fails carries its error, Released Cells pass through', async () => {
    const remove = [
      registerReleasedCells({
        code: 'test.board_cells',
        labelKey: 'huvela.test.released',
        permission: 'huvela.insights.view',
        read: async () => ({ ruleKey: 'huvela.test.rule', releasedAt: null, cells: [{ key: 'total', coordinates: {}, state: 'value', value: 42, reason: null }] }),
      }),
      registerBoard({
        code: 'test.board',
        labelKey: 'huvela.test.board',
        audience: 'hr',
        permission: 'huvela.insights.view',
        tiles: [
          { key: 'headcount', metric: 'test.headcount', display: 'trend', months: 3, granularity: 'month' },
          { key: 'missing', metric: 'test.nothing', display: 'number', months: 1, granularity: 'total' },
          { key: 'released', released: 'test.board_cells', display: 'table', months: 12 },
        ],
      }),
    ];
    try {
      const a = await arrange();
      const board = await evaluateBoard(a.viewer.ctx, { code: 'test.board', on: MONTHS.to });
      const [trend, missing, released] = board.tiles;
      expect(trend?.kind === 'metric' && totals(trend.evaluation)).toEqual([['2026-08', 7], ['2026-09', 6], ['2026-10', 6]]);
      expect(missing).toMatchObject({ kind: 'error', error: { code: 'not_found' } });
      expect(released).toMatchObject({ kind: 'released', cells: { cells: [{ value: 42 }] } });
      const outsider = await a.t.asUser({ id: 'outsider' }, { permissions: [] });
      await expect(evaluateBoard(outsider.ctx, { code: 'test.board', on: MONTHS.to })).rejects.toMatchObject({ code: 'no_permission' });
      await expect(evaluateBoard(a.viewer.ctx, { code: 'test.none', on: MONTHS.to })).rejects.toMatchObject({ code: 'not_found' });
    }
    finally {
      while (remove.length > 0) remove.pop()!();
    }
  });
});
