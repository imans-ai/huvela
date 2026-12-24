/**
 * Property tests of the pipeline over generated populations: every value cell's Explanation gives
 * its value back (`recompute` over the cell's components), each value agrees with a computation
 * written here from the rows without the kernel's code, and an additive Metric's units add up to
 * its total while a rate's total is never the average of its units' rates.
 */
import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import type { Measure } from './definition';
import { type Formula, recompute } from './explanation';
import { type SpineInterval, indexSpine } from './join';
import { bucketsOf, daysOf, overlap } from './periods';
import { type PipelineSource, runPipeline } from './pipeline';

function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  return { int, pick: <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]! };
}

const PERIOD = { from: LocalDate.parse('2026-01-01'), to: LocalDate.parse('2026-06-30') };
const UNITS = ['u1', 'u2', 'u3'];

interface Person {
  readonly id: string;
  readonly unit: string;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

function population(seed: number): Person[] {
  const random = generator(seed);
  return Array.from({ length: random.int(1, 14) }, (_, index) => {
    const from = LocalDate.addDays(LocalDate.parse('2025-10-01'), random.int(0, 200));
    const leaves = random.int(0, 2) === 0;
    return { id: `r${index}`, unit: random.pick(UNITS), from, to: leaves ? LocalDate.addDays(from, random.int(10, 250)) : null };
  });
}

function sources(people: readonly Person[]) {
  const spine: SpineInterval[] = people.map(person => ({
    relationshipId: person.id,
    personId: `p-${person.id}`,
    legalEntityId: 'le',
    establishmentId: null,
    units: ['root', person.unit],
    from: person.from,
    to: person.to,
    restricted: false,
    values: {},
  }));
  const employment: PipelineSource = {
    code: 'gen.employment',
    grain: 'interval',
    subject: 'relationship',
    columns: { relationship: { role: 'key', type: 'id', dataClass: 'employment' }, from: { role: 'from', type: 'date', dataClass: 'employment' }, to: { role: 'to', type: 'date', dataClass: 'employment' } },
    restricted: 'excluded',
    rows: people.map(person => ({ relationship: person.id, from: person.from, to: person.to })),
  };
  const exits: PipelineSource = {
    code: 'gen.exits',
    grain: 'event',
    subject: 'relationship',
    columns: { relationship: { role: 'key', type: 'id', dataClass: 'employment' }, on: { role: 'date', type: 'date', dataClass: 'employment' } },
    restricted: 'excluded',
    rows: people.filter(person => person.to !== null).map(person => ({ relationship: person.id, on: person.to })),
  };
  return { spine: indexSpine(spine), employment, exits };
}

const rate: Formula = { aggregation: 'rate_over_exposure', scale: 100, unit: 'percent', zeroDenominator: 'not_applicable' };
const exposure: Measure = { source: 'gen.employment', window: 'exposure', kind: 'exposure' };
const events: Measure = { source: 'gen.exits', window: 'in_period', kind: 'rows' };
const SEEDS = Array.from({ length: 60 }, (_, index) => index + 1);

describe('the Explanation recomputes the same value', () => {
  it.each(SEEDS)('a turnover rate by month and unit (seed %i)', (seed) => {
    const people = population(seed);
    const { spine, employment, exits } = sources(people);
    const buckets = bucketsOf(PERIOD, 'month');
    const output = runPipeline({
      formula: rate,
      numerator: { measure: events, source: exits },
      denominator: { measure: exposure, source: employment },
      spine,
      spineValues: [],
      dimensionSources: new Map(),
      buckets,
      dimensions: ['unit'],
      filters: {},
      scope: { kind: 'organization' },
      openTier: true,
    });
    for (const cell of output.cells) {
      expect(recompute(rate, cell.components)).toBe(cell.value);
      const unit = cell.coordinates.unit;
      const members = people.filter(person => unit === undefined || person.unit === unit);
      const days = members.reduce((sum, person) => sum + daysOf(overlap({ from: person.from, to: person.to ?? PERIOD.to }, cell.bucket) ?? { from: cell.bucket.from, to: LocalDate.addDays(cell.bucket.from, -1) }), 0);
      const leavers = members.filter(person => person.to !== null && cell.bucket.from <= person.to && person.to <= cell.bucket.to).length;
      expect(cell.components).toEqual({ numerator: leavers, denominator: days, days: cell.bucket.days });
      if (days === 0) expect(cell.value).toBeNull();
      else expect(cell.value).toBeCloseTo((leavers / (days / cell.bucket.days)) * 100, 5);
    }
  });

  it.each(SEEDS)('an additive count adds up by unit to its total, and a rate does not average (seed %i)', (seed) => {
    const people = population(seed);
    const { spine, employment, exits } = sources(people);
    const buckets = bucketsOf(PERIOD, 'quarter');
    const counted = runPipeline({
      formula: { aggregation: 'count', scale: 1, unit: 'count', zeroDenominator: 'not_applicable' },
      numerator: { measure: events, source: exits },
      denominator: null,
      spine,
      spineValues: [],
      dimensionSources: new Map(),
      buckets,
      dimensions: ['unit'],
      filters: {},
      scope: { kind: 'organization' },
      openTier: true,
    });
    for (const bucket of buckets) {
      const cells = counted.cells.filter(cell => cell.bucket.key === bucket.key);
      const all = cells.find(cell => !('unit' in cell.coordinates))!;
      expect(cells.filter(cell => 'unit' in cell.coordinates).reduce((sum, cell) => sum + cell.value!, 0)).toBe(all.value);
    }
    const rated = runPipeline({
      formula: rate,
      numerator: { measure: events, source: exits },
      denominator: { measure: exposure, source: employment },
      spine,
      spineValues: [],
      dimensionSources: new Map(),
      buckets,
      dimensions: ['unit'],
      filters: {},
      scope: { kind: 'organization' },
      openTier: true,
    });
    for (const bucket of buckets) {
      const cells = rated.cells.filter(cell => cell.bucket.key === bucket.key);
      const all = cells.find(cell => !('unit' in cell.coordinates))!;
      const parts = cells.filter(cell => 'unit' in cell.coordinates);
      const summed = parts.reduce((sum, cell) => ({ numerator: sum.numerator + cell.components.numerator, denominator: sum.denominator + (cell.components.denominator ?? 0) }), { numerator: 0, denominator: 0 });
      expect({ numerator: all.components.numerator, denominator: all.components.denominator }).toEqual(summed);
    }
  });
});
