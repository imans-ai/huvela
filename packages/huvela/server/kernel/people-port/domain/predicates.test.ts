import { describe, expect, it } from 'vitest';
import { newId } from '../../ids';
import { LocalDate } from '../../time';
import {
  RELATIONSHIP_KINDS, RELATIONSHIP_PREDICATE_KINDS, type RelationshipFacts, type RelationshipPredicate, TENURE_BANDS, UNKNOWN, parseRelationshipPredicates,
  relationshipMatches, tenureBand, tenureRange,
} from './predicates';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');
const [entity, other, site, location, unit, parent, root, job] = Array.from({ length: 8 }, () => newId());

const facts = (overrides: Partial<RelationshipFacts> = {}): RelationshipFacts => ({
  relationshipId: newId(),
  personId: newId(),
  on: ON,
  legalEntityId: entity!,
  kind: 'employee',
  start: day('2024-01-02'),
  end: null,
  serviceFrom: day('2024-01-02'),
  establishmentId: site!,
  workLocationId: location!,
  arrangement: 'hybrid',
  unitId: unit!,
  unitLine: [unit!, parent!, root!],
  jobId: job!,
  workerCategory: 'clt',
  managesPeople: false,
  ...overrides,
});

const matches = (predicates: readonly RelationshipPredicate[], overrides: Partial<RelationshipFacts> = {}, on = ON) =>
  relationshipMatches(predicates, { ...facts(overrides), on }, on);

describe('the closed vocabulary', () => {
  it('offers only organisational criteria, never a forbidden one', () => {
    expect(RELATIONSHIP_PREDICATE_KINDS).toEqual([
      'legal_entity', 'establishment', 'work_location', 'unit', 'job', 'relationship_kind', 'worker_category', 'work_arrangement', 'tenure', 'manages_people',
    ]);
    for (const forbidden of ['age', 'sex', 'gender', 'nationality', 'union', 'representative', 'custom_field', 'salary', 'health', 'disciplinary', 'performance']) {
      expect(() => parseRelationshipPredicates([{ kind: forbidden, values: ['x'] }])).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    }
  });

  it('refuses an empty list of values, an unknown value and an extra key', () => {
    expect(() => parseRelationshipPredicates([{ kind: 'job', values: [] }])).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    expect(() => parseRelationshipPredicates([{ kind: 'tenure', values: ['decades'] }])).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    expect(() => parseRelationshipPredicates([{ kind: 'manages_people', value: false }])).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    expect(parseRelationshipPredicates([{ kind: 'unit', values: [unit], descendants: true }, { kind: 'manages_people' }])).toHaveLength(2);
  });

  it('keeps the people area\'s list of Relationship Kinds', () => {
    expect(RELATIONSHIP_KINDS).toEqual(['employee', 'intern', 'officer', 'contractor', 'external_worker']);
  });
});

describe('relationshipMatches', () => {
  it('holds when every predicate holds for the relationship, and any value of a predicate may', () => {
    expect(matches([])).toBe(true);
    expect(matches([{ kind: 'legal_entity', values: [other!, entity!] }, { kind: 'job', values: [job!] }, { kind: 'work_arrangement', values: ['hybrid'] }])).toBe(true);
    expect(matches([{ kind: 'legal_entity', values: [entity!] }, { kind: 'relationship_kind', values: ['intern'] }])).toBe(false);
    expect(matches([{ kind: 'establishment', values: [site!] }, { kind: 'work_location', values: [location!] }, { kind: 'worker_category', values: ['clt', 'intern'] }])).toBe(true);
  });

  it('matches a unit directly, or below it with descendants', () => {
    expect(matches([{ kind: 'unit', values: [unit!], descendants: false }])).toBe(true);
    expect(matches([{ kind: 'unit', values: [root!], descendants: false }])).toBe(false);
    expect(matches([{ kind: 'unit', values: [root!], descendants: true }])).toBe(true);
    // A unit that is not open on the date has no line: it matches only directly.
    expect(matches([{ kind: 'unit', values: [root!], descendants: true }], { unitLine: [] })).toBe(false);
    expect(matches([{ kind: 'unit', values: [unit!], descendants: false }], { unitLine: [] })).toBe(true);
  });

  it('never matches an unknown fact, nor a missing Work Location or Job', () => {
    const unknown = { establishmentId: UNKNOWN, workLocationId: UNKNOWN, arrangement: UNKNOWN, unitId: UNKNOWN, unitLine: UNKNOWN, jobId: UNKNOWN, workerCategory: UNKNOWN } as const;
    for (const predicate of [
      { kind: 'establishment', values: [site!] },
      { kind: 'work_location', values: [location!] },
      { kind: 'work_arrangement', values: ['on_site', 'hybrid', 'remote'] },
      { kind: 'unit', values: [unit!], descendants: false },
      { kind: 'unit', values: [root!], descendants: true },
      { kind: 'job', values: [job!] },
      { kind: 'worker_category', values: ['clt'] },
    ] as const satisfies readonly RelationshipPredicate[]) {
      expect(matches([predicate], unknown), predicate.kind).toBe(false);
    }
    expect(matches([{ kind: 'legal_entity', values: [entity!] }], unknown)).toBe(true);
    expect(matches([{ kind: 'work_location', values: [location!] }], { workLocationId: null })).toBe(false);
    expect(matches([{ kind: 'job', values: [job!] }], { jobId: null })).toBe(false);
  });

  it('matches a relationship from its first day to its last, and nothing outside', () => {
    const span = { start: day('2026-11-14'), end: day('2026-11-20'), serviceFrom: day('2026-11-14') };
    expect(matches([], span, day('2026-11-13'))).toBe(false);
    expect(matches([], span, day('2026-11-14'))).toBe(true);
    expect(matches([], span, day('2026-11-20'))).toBe(true);
    expect(matches([], span, day('2026-11-21'))).toBe(false);
  });

  it('matches a manager only with manages_people', () => {
    expect(matches([{ kind: 'manages_people' }])).toBe(false);
    expect(matches([{ kind: 'manages_people' }], { managesPeople: true })).toBe(true);
  });

  it('refuses facts read for another date', () => {
    expect(() => relationshipMatches([], facts(), day('2026-11-15'))).toThrow(TypeError);
  });
});

describe('tenure bands', () => {
  it('counts from the service start, each band including its lower bound', () => {
    const band = (from: string, on = '2026-11-14') => tenureBand(day(from), day(on));
    expect(band('2026-08-15')).toBe('under_3_months');
    expect(band('2026-08-14')).toBe('months_3_to_12');
    expect(band('2025-11-15')).toBe('months_3_to_12');
    expect(band('2025-11-14')).toBe('years_1_to_3');
    expect(band('2023-11-14')).toBe('years_3_to_5');
    expect(band('2021-11-15')).toBe('years_3_to_5');
    expect(band('2021-11-14')).toBe('over_5_years');
    expect(band('2027-01-01')).toBe('under_3_months');
  });

  it('follows month ends: 30 November completes 3 months on 28 February', () => {
    expect(tenureBand(day('2026-11-30'), day('2027-02-27'))).toBe('under_3_months');
    expect(tenureBand(day('2026-11-30'), day('2027-02-28'))).toBe('months_3_to_12');
    expect(tenureBand(day('2026-12-01'), day('2027-02-28'))).toBe('under_3_months');
    expect(tenureRange('under_3_months', day('2027-02-28'))).toEqual({ after: day('2026-11-30'), until: null });
  });

  it('gives ranges that cover every start once, on every day of a leap year', () => {
    for (let on = day('2028-01-01'); on <= day('2028-12-31'); on = LocalDate.addDays(on, 1)) {
      const ranges = TENURE_BANDS.map(band => tenureRange(band, on));
      expect(ranges[0]!.until).toBeNull();
      expect(ranges.at(-1)!.after).toBeNull();
      for (let index = 1; index < ranges.length; index += 1) expect(ranges[index]!.until).toBe(ranges[index - 1]!.after);
      for (const months of [3, 12, 36, 60]) {
        const boundary = ranges[[3, 12, 36, 60].indexOf(months)]!.after!;
        expect(LocalDate.addMonths(boundary, months) <= on).toBe(true);
        expect(LocalDate.addMonths(LocalDate.addDays(boundary, 1), months) > on).toBe(true);
      }
    }
  });
});
