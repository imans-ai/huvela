import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import type { Measure } from './definition';
import type { Formula } from './explanation';
import { type DimensionInterval, type SpineInterval, indexDimension, indexSpine, splitAt } from './join';
import { bucketsOf } from './periods';
import { CELL_CAP, type FactRow, type PipelineInput, type PipelineSource, runPipeline } from './pipeline';

const day = (text: string) => LocalDate.parse(text);

function spineRow(relationshipId: string, from: string, to: string | null, unit: string, extra: Partial<SpineInterval> = {}): SpineInterval {
  return {
    relationshipId,
    personId: `p-${relationshipId}`,
    legalEntityId: 'le-1',
    establishmentId: 'est-1',
    units: ['root', unit],
    from: day(from),
    to: to === null ? null : day(to),
    restricted: false,
    values: { kind: 'employee' },
    ...extra,
  };
}

/** Four relationships in two units; r3 moves from u1 to u2 on 1 March; r4 leaves on 15 February. */
const SPINE = [
  spineRow('r1', '2025-01-01', null, 'u1'),
  spineRow('r2', '2025-01-01', null, 'u1'),
  spineRow('r3', '2025-01-01', '2026-02-28', 'u1'),
  spineRow('r3', '2026-03-01', null, 'u2'),
  spineRow('r4', '2025-01-01', '2026-02-15', 'u2'),
];

const employment: PipelineSource = {
  code: 'test.employment',
  grain: 'interval',
  subject: 'relationship',
  columns: {
    relationship: { role: 'key', type: 'id', dataClass: 'employment' },
    from: { role: 'from', type: 'date', dataClass: 'employment' },
    to: { role: 'to', type: 'date', dataClass: 'employment' },
    fte: { role: 'quantity', type: 'decimal', dataClass: 'employment' },
  },
  restricted: 'counts_in_open_tier',
  rows: [
    { relationship: 'r1', from: '2025-01-01', to: null, fte: '1' },
    { relationship: 'r2', from: '2025-01-01', to: null, fte: '0.5' },
    { relationship: 'r3', from: '2025-01-01', to: null, fte: '1' },
    { relationship: 'r4', from: '2025-01-01', to: '2026-02-15', fte: '1' },
  ],
};

const exits: PipelineSource = {
  code: 'test.exits',
  grain: 'event',
  subject: 'relationship',
  columns: {
    relationship: { role: 'key', type: 'id', dataClass: 'employment' },
    on: { role: 'date', type: 'date', dataClass: 'employment' },
    separation_class: { role: 'dimension', type: 'code', dataClass: 'employment' },
  },
  restricted: 'counts_in_open_tier',
  rows: [{ relationship: 'r4', on: '2026-02-15', separation_class: 'voluntary' }],
};

const formula = (aggregation: Formula['aggregation'], scale = 1): Formula => ({ aggregation, scale, unit: 'count', zeroDenominator: 'not_applicable' });
const stock: Measure = { source: employment.code, window: 'reference_date', kind: 'rows' };
const exposure: Measure = { source: employment.code, window: 'exposure', kind: 'exposure' };
const events: Measure = { source: exits.code, window: 'in_period', kind: 'rows' };

function input(overrides: Partial<PipelineInput>): PipelineInput {
  return {
    formula: formula('count'),
    numerator: { measure: stock, source: employment },
    denominator: null,
    spine: indexSpine(SPINE),
    spineValues: ['kind'],
    dimensionSources: new Map(),
    buckets: bucketsOf({ from: day('2026-01-01'), to: day('2026-03-31') }, 'month'),
    dimensions: [],
    filters: {},
    scope: { kind: 'organization' },
    openTier: true,
    ...overrides,
  };
}

const valueAt = (output: ReturnType<typeof runPipeline>, bucket: string, coordinates: Record<string, string | null> = {}) =>
  output.cells.find(cell => cell.bucket.key === bucket && JSON.stringify(cell.coordinates) === JSON.stringify(coordinates))?.value;

describe('a stock read on each bucket\'s last day', () => {
  it('counts the relationships active then, under the unit they were in that day', () => {
    const output = runPipeline(input({ dimensions: ['unit'] }));
    expect(['2026-01', '2026-02', '2026-03'].map(bucket => valueAt(output, bucket))).toEqual([4, 3, 3]);
    expect(valueAt(output, '2026-02', { unit: 'u1' })).toBe(3);
    expect(valueAt(output, '2026-03', { unit: 'u1' })).toBe(2);
    expect(valueAt(output, '2026-03', { unit: 'u2' })).toBe(1);
  });

  it('is semi-additive: units add up to the total on a date, and a total over the period is the last day\'s stock, not a sum', () => {
    const output = runPipeline(input({ dimensions: ['unit'] }));
    for (const bucket of ['2026-01', '2026-02', '2026-03']) {
      const units = output.cells.filter(cell => cell.bucket.key === bucket && 'unit' in cell.coordinates);
      expect(units.reduce((total, cell) => total + cell.value!, 0)).toBe(valueAt(output, bucket));
    }
    const total = runPipeline(input({ buckets: bucketsOf({ from: day('2026-01-01'), to: day('2026-03-31') }, 'total') }));
    expect(valueAt(total, 'total')).toBe(3);
  });

  it('sums a quantity on the reference date (FTE)', () => {
    const output = runPipeline(input({ formula: formula('sum'), numerator: { measure: { ...stock, kind: 'sum', column: 'fte' }, source: employment } }));
    expect(valueAt(output, '2026-01')).toBe(3.5);
    expect(valueAt(output, '2026-03')).toBe(2.5);
  });

  it('keeps the scope and the measure\'s fixed conditions', () => {
    const scoped = runPipeline(input({ scope: { kind: 'unit', id: 'u2' } }));
    expect(valueAt(scoped, '2026-01')).toBe(1);
    expect(valueAt(scoped, '2026-03')).toBe(1);
    const all = runPipeline(input({ scope: { kind: 'unit', id: 'root' } }));
    expect(valueAt(all, '2026-01')).toBe(4);
    const none = runPipeline(input({ numerator: { measure: { ...stock, where: { kind: ['apprentice'] } }, source: employment } }));
    expect(valueAt(none, '2026-01')).toBe(0);
  });
});

describe('exposure and rates', () => {
  it('averages headcount by calendar days, including days after an exit', () => {
    const output = runPipeline(input({
      formula: formula('average_over_days'),
      numerator: { measure: exposure, source: employment },
      dimensions: ['unit'],
    }));
    const february = output.cells.find(cell => cell.bucket.key === '2026-02' && Object.keys(cell.coordinates).length === 0);
    expect(february?.components).toEqual({ numerator: 99, denominator: null, days: 28 });
    expect(february?.value).toBeCloseTo(99 / 28, 6);
    expect(valueAt(output, '2026-02', { unit: 'u2' })).toBeCloseTo(15 / 28, 6);
  });

  it('takes the maximum of the eligible reference-date quantities without summing unit maxima', () => {
    const maximum = input({ formula: formula('maximum'), numerator: { measure: { ...stock, kind: 'sum', column: 'fte' }, source: employment }, dimensions: ['unit'] });
    expect(valueAt(runPipeline(maximum), '2026-01')).toBe(1);
    expect(valueAt(runPipeline({ ...maximum, scope: { kind: 'unit', id: 'absent' } }), '2026-01')).toBeNull();
  });
  it('splits an interval at each change of the spine, so a day counts once, where it was', () => {
    const output = runPipeline(input({
      formula: formula('sum'),
      numerator: { measure: exposure, source: employment },
      buckets: bucketsOf({ from: day('2026-02-01'), to: day('2026-03-31') }, 'total'),
      dimensions: ['unit'],
    }));
    // 59 days: r1, r2 whole in u1; r3 28 days in u1 then 31 in u2; r4 15 days in u2.
    expect(valueAt(output, 'total')).toBe(59 * 3 + 15);
    expect(valueAt(output, 'total', { unit: 'u1' })).toBe(59 * 2 + 28);
    expect(valueAt(output, 'total', { unit: 'u2' })).toBe(31 + 15);
  });

  it('recomputes a rate from summed components, never from the rates of its parts', () => {
    const output = runPipeline(input({
      formula: formula('rate_over_exposure', 100),
      numerator: { measure: events, source: exits },
      denominator: { measure: exposure, source: employment },
      buckets: bucketsOf({ from: day('2026-02-01'), to: day('2026-02-28') }, 'month'),
      dimensions: ['unit'],
    }));
    const total = output.cells.find(cell => cell.bucket.key === '2026-02' && Object.keys(cell.coordinates).length === 0)!;
    // Average headcount: (28 + 28 + 28 + 15) / 28 days; one exit.
    expect(total.components).toEqual({ numerator: 1, denominator: 99, days: 28 });
    expect(total.value).toBeCloseTo((1 / (99 / 28)) * 100, 6);
    const units = output.cells.filter(cell => 'unit' in cell.coordinates);
    expect(units.map(cell => [cell.coordinates.unit, cell.components.numerator, cell.components.denominator])).toEqual(expect.arrayContaining([['u1', 0, 84], ['u2', 1, 15]]));
    const averageOfRates = units.reduce((sum, cell) => sum + cell.value!, 0) / units.length;
    expect(total.value).not.toBeCloseTo(averageOfRates, 2);
  });

  it('leaves the denominator whole for a dimension only the numerator carries', () => {
    const output = runPipeline(input({
      formula: formula('rate_over_exposure', 100),
      numerator: { measure: events, source: exits },
      denominator: { measure: exposure, source: employment },
      buckets: bucketsOf({ from: day('2026-02-01'), to: day('2026-02-28') }, 'month'),
      dimensions: ['separation_class'],
    }));
    const voluntary = output.cells.find(cell => cell.coordinates.separation_class === 'voluntary')!;
    expect(voluntary.components).toEqual({ numerator: 1, denominator: 99, days: 28 });
    expect(output.partDimensions).toEqual({ numerator: ['separation_class'], denominator: [] });
  });

  it('gives no value to a ratio over nothing', () => {
    const output = runPipeline(input({
      formula: formula('ratio'),
      numerator: { measure: events, source: exits },
      denominator: { measure: stock, source: employment },
      scope: { kind: 'legal_entity', id: 'le-elsewhere' },
    }));
    expect(output.cells.every(cell => cell.value === null)).toBe(true);
  });
});

describe('restricted records', () => {
  const restrictedSpine = [...SPINE.slice(0, 4), spineRow('r4', '2025-01-01', '2026-02-15', 'u2', { restricted: true })];

  it('count in an open-tier Metric when the source says so, and are left out and counted otherwise', () => {
    const open = runPipeline(input({ spine: indexSpine(restrictedSpine) }));
    expect(valueAt(open, '2026-01')).toBe(4);
    expect(open.exclusions).toEqual([]);
    const excluded = runPipeline(input({ spine: indexSpine(restrictedSpine), numerator: { measure: stock, source: { ...employment, restricted: 'excluded' } } }));
    expect(valueAt(excluded, '2026-01')).toBe(3);
    expect(excluded.exclusions).toEqual([{ code: 'restricted_records', count: 1 }]);
    const sensitive = runPipeline(input({ spine: indexSpine(restrictedSpine), openTier: false }));
    expect(valueAt(sensitive, '2026-01')).toBe(3);
  });
});

describe('join cardinality', () => {
  it('refuses a spine whose intervals of one relationship overlap', () => {
    expect(() => indexSpine([...SPINE, spineRow('r1', '2026-01-01', null, 'u2')])).toThrowError(expect.objectContaining({ code: 'domain_rule_violated', i18nKey: 'huvela.analytics.errors.join_cardinality' }));
  });

  it('refuses a Dimension Source whose values of one relationship overlap', () => {
    const rows: DimensionInterval[] = [
      { relationshipId: 'r1', from: day('2025-01-01'), to: null, value: 'l1' },
      { relationshipId: 'r1', from: day('2026-01-01'), to: null, value: 'l2' },
    ];
    expect(() => indexDimension('test.level', rows)).toThrowError(expect.objectContaining({ i18nKey: 'huvela.analytics.errors.join_cardinality' }));
  });

  it('refuses a Person fact that meets two relationships on its date', () => {
    const twoJobs = indexSpine([spineRow('a', '2025-01-01', null, 'u1', { personId: 'p' }), spineRow('b', '2025-06-01', null, 'u2', { personId: 'p' })]);
    const personEvents: PipelineSource = {
      code: 'test.person_events',
      grain: 'event',
      subject: 'person',
      columns: { person: { role: 'key', type: 'id', dataClass: 'employment' }, on: { role: 'date', type: 'date', dataClass: 'employment' } },
      restricted: 'excluded',
      rows: [{ person: 'p', on: '2026-01-10' }],
    };
    expect(() => runPipeline(input({ spine: twoJobs, numerator: { measure: events, source: personEvents } }))).toThrowError(expect.objectContaining({ i18nKey: 'huvela.analytics.errors.join_cardinality' }));
    const early = { ...personEvents, rows: [{ person: 'p', on: '2025-03-10' }] as FactRow[] };
    const output = runPipeline(input({ spine: twoJobs, numerator: { measure: events, source: early }, buckets: bucketsOf({ from: day('2025-03-01'), to: day('2025-03-31') }, 'month') }));
    expect(valueAt(output, '2025-03')).toBe(1);
  });

  it('splits exposure at a Dimension Source\'s changes', () => {
    const level = indexDimension('test.level', [
      { relationshipId: 'r1', from: day('2025-01-01'), to: day('2026-01-20'), value: 'junior' },
      { relationshipId: 'r1', from: day('2026-01-21'), to: null, value: 'senior' },
    ]);
    const output = runPipeline(input({
      formula: formula('sum'),
      numerator: { measure: exposure, source: { ...employment, rows: employment.rows.slice(0, 1) } },
      dimensionSources: new Map([['test.level', level]]),
      buckets: bucketsOf({ from: day('2026-01-01'), to: day('2026-01-31') }, 'month'),
      dimensions: ['test.level'],
    }));
    expect(valueAt(output, '2026-01', { 'test.level': 'junior' })).toBe(20);
    expect(valueAt(output, '2026-01', { 'test.level': 'senior' })).toBe(11);
    expect(splitAt({ from: day('2026-01-01'), to: day('2026-01-31') }, [day('2026-01-21'), day('2026-01-01')]).length).toBe(2);
  });
});

describe('periods and the cell cap', () => {
  const results: PipelineSource = {
    code: 'test.results',
    grain: 'period',
    subject: 'relationship',
    columns: {
      relationship: { role: 'key', type: 'id', dataClass: 'employment' },
      from: { role: 'from', type: 'date', dataClass: 'employment' },
      to: { role: 'to', type: 'date', dataClass: 'employment' },
      hours: { role: 'quantity', type: 'decimal', dataClass: 'employment' },
    },
    restricted: 'excluded',
    rows: [{ relationship: 'r1', from: '2026-01-01', to: '2026-01-31', hours: '160' }, { relationship: 'r2', from: '2026-01-01', to: '2026-01-31', hours: '80' }],
  };

  it('places a period row in the bucket that holds it, and refuses a finer bucket', () => {
    const monthly = runPipeline(input({ formula: formula('sum'), numerator: { measure: { source: results.code, window: 'in_period', kind: 'sum', column: 'hours' }, source: results } }));
    expect(valueAt(monthly, '2026-01')).toBe(240);
    const quarterly = { ...results, rows: [{ relationship: 'r1', from: '2026-01-01', to: '2026-03-31', hours: '480' }] };
    expect(() => runPipeline(input({ formula: formula('sum'), numerator: { measure: { source: results.code, window: 'in_period', kind: 'sum', column: 'hours' }, source: quarterly } })))
      .toThrowError(expect.objectContaining({ code: 'invalid_input', i18nKey: 'huvela.analytics.errors.finer_than_source' }));
  });

  it(`refuses more than ${CELL_CAP} cells`, () => {
    const many = Array.from({ length: 1100 }, (_, index) => spineRow(`m${index}`, '2025-01-01', null, `unit-${index}`));
    const rows = many.map(row => ({ relationship: row.relationshipId, from: '2025-01-01', to: null, fte: '1' }));
    const run = (months: string) => runPipeline(input({
      spine: indexSpine(many),
      numerator: { measure: stock, source: { ...employment, rows } },
      buckets: bucketsOf({ from: day('2026-01-01'), to: day(months) }, 'month'),
      dimensions: ['unit'],
    }));
    expect(run('2026-01-31').cells).toHaveLength(1101);
    expect(() => run('2026-02-28')).toThrowError(expect.objectContaining({ code: 'invalid_input', i18nKey: 'huvela.analytics.errors.too_many_cells' }));
  });
});
