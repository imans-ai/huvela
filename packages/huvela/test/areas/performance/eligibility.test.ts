/**
 * Cycle eligibility with reasons: the predicates over one relationship on the reference date,
 * explicit inclusions and exclusions, the admission cut-off, the warnings and the population hash.
 */
import { describe, expect, it } from 'vitest';
import { type Candidate, type EligibilityRule, evaluatePopulation, populationHash, ruleProblem } from '../../../server/areas/performance/cycles/eligibility';
import type { RelationshipFacts } from '../../../server/kernel/people-port';
import { LocalDate } from '../../../server/kernel/time';

const ON = LocalDate.parse('2026-11-14');
const ENTITY_A = '0190a000-0000-7000-8000-00000000000a';
const ENTITY_B = '0190a000-0000-7000-8000-00000000000b';

function candidate(key: string, extra: Partial<RelationshipFacts> = {}, options: { user?: boolean; manager?: string | null } = {}): Candidate {
  const relationshipId = `0190a000-0000-7000-8000-0000000001${key}`;
  const personId = `0190a000-0000-7000-8000-0000000002${key}`;
  return {
    facts: {
      relationshipId,
      personId,
      on: ON,
      legalEntityId: ENTITY_A,
      kind: 'employee',
      start: LocalDate.parse('2024-01-02'),
      end: null,
      serviceFrom: LocalDate.parse('2024-01-02'),
      establishmentId: 'unknown',
      workLocationId: null,
      arrangement: 'on_site',
      unitId: 'unknown',
      unitLine: 'unknown',
      jobId: null,
      workerCategory: 'unknown',
      managesPeople: false,
      ...extra,
    } as RelationshipFacts,
    hasUserAccount: options.user ?? true,
    manager: options.manager === null ? null : { relationshipId: `0190a000-0000-7000-8000-0000000003${key}`, personId: options.manager ?? `0190a000-0000-7000-8000-0000000004${key}` },
  };
}

const rule = (extra: Partial<EligibilityRule> = {}): EligibilityRule => ({ predicates: [], admittedOnOrBefore: null, include: [], exclude: [], ...extra });

describe('evaluatePopulation', () => {
  it('takes in every relationship the predicates match, with what matched', () => {
    const population = evaluatePopulation(
      rule({ predicates: [{ kind: 'legal_entity', values: [ENTITY_A] }] }),
      [candidate('01'), candidate('02', { legalEntityId: ENTITY_B })],
      ON,
    );
    expect(population.included.map(entry => entry.relationshipId)).toEqual([candidate('01').facts.relationshipId]);
    expect(population.included[0]?.matched).toEqual(['legal_entity']);
    expect(population.excluded).toEqual([]);
  });

  it('says why a relationship is left out: excluded, admitted after the cut-off, not in force', () => {
    const late = candidate('02', { start: LocalDate.parse('2026-10-01') });
    const gone = candidate('03', { end: LocalDate.parse('2026-01-31') });
    const population = evaluatePopulation(
      rule({ exclude: [candidate('01').facts.relationshipId], include: [gone.facts.relationshipId], admittedOnOrBefore: LocalDate.parse('2026-06-30') }),
      [candidate('01'), late, gone],
      ON,
    );
    expect(population.included).toEqual([]);
    expect(population.excluded.map(entry => entry.reason)).toEqual(['excluded', 'admitted_after', 'not_in_force']);
  });

  it('takes in an explicit inclusion whatever the predicates say', () => {
    const outside = candidate('02', { legalEntityId: ENTITY_B });
    const population = evaluatePopulation(rule({ predicates: [{ kind: 'legal_entity', values: [ENTITY_A] }], include: [outside.facts.relationshipId] }), [outside], ON);
    expect(population.included[0]?.matched).toEqual(['included']);
  });

  it('warns about a Person without a user account and a relationship nobody else manages', () => {
    const self = candidate('03');
    const selfManaged: Candidate = { ...self, manager: { relationshipId: self.facts.relationshipId, personId: self.facts.personId } };
    const population = evaluatePopulation(rule(), [candidate('01', {}, { user: false }), candidate('02', {}, { manager: null }), selfManaged], ON);
    expect(population.included.map(entry => entry.warnings)).toEqual([['no_user_account'], ['no_reviewing_manager'], ['no_reviewing_manager']]);
    expect(population.included[2]?.manager).toBeNull();
  });

  it('hashes the population independently of order', () => {
    const population = evaluatePopulation(rule(), [candidate('01'), candidate('02')], ON);
    expect(population.hash).toBe(populationHash([candidate('02').facts.relationshipId, candidate('01').facts.relationshipId]));
  });

  it('refuses a relationship both included and excluded', () => {
    expect(ruleProblem(rule({ include: ['x'], exclude: ['x'] }))).toBe('included_and_excluded');
    expect(ruleProblem(rule({ include: ['x'] }))).toBeNull();
  });
});
