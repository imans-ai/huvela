/**
 * The resolver's pure core over candidate sets (ADR 0005), with a small precedence function of the
 * kind a pack writes: the statutory value is a floor, a Company Policy above it wins, and two
 * agreements the function cannot rank are a conflict.
 */
import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import {
  type Candidate, type DecideInput, type FloorCheck, type ParameterRules, type PrecedenceDecision, type PrecedenceInput, type RuleParameter,
  decide,
} from './decide';
import { compareRuleValues, parseRuleValue } from './values';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');

const premium: RuleParameter = { key: 'test.premium', type: 'rate', unit: 'fraction', labelKey: 'test.premium', qualifiers: {}, example: true };
const PIN = { pack: 'test', release: '2026.1', key: 'test.limits', version: '2026.1', hash: 'sha256:00' };

function candidate(id: string, source: Candidate['source'], value: Candidate['value'], facts: Candidate['facts'] = {}): Candidate {
  return {
    id,
    source,
    value,
    validFrom: day('2026-01-01'),
    validTo: null,
    origin: { labelKey: `test.${source}`, label: null, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
    facts,
  };
}

/** The law's minimum is a floor for every other source; a policy above the base wins; two agreements tie. */
function floorThenPolicy(input: PrecedenceInput<{ minimum: string }>): PrecedenceDecision {
  const minimum = input.statutory!.minimum;
  const floorChecks: FloorCheck[] = input.candidates
    .filter(item => item.source !== 'statutory' && item.value !== null)
    .map(item => ({
      candidateId: item.id,
      bound: 'minimum',
      limit: minimum,
      passed: (compareRuleValues('rate', item.value!, minimum) ?? -1) >= 0,
      reference: 'Test Act art. 1',
    }));
  if (floorChecks.some(check => !check.passed)) return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation', floorChecks };
  const agreements = input.candidates.filter(item => item.source === 'collective_agreement');
  if (agreements.length > 1) return { status: 'conflict', between: agreements.map(item => item.id), floorChecks };
  const policy = input.candidates.find(item => item.source === 'company_policy');
  const base = agreements[0] ?? input.candidates.find(item => item.source === 'statutory')!;
  const winner = policy && (compareRuleValues('rate', policy.value!, base.value!) ?? 0) > 0 ? policy : base;
  return { status: 'resolved', winner: winner.id, floorChecks };
}

const rules: ParameterRules = {
  datasetKey: 'test.limits',
  statutory: content => ({ value: (content as { minimum: string }).minimum, reference: 'Test Act art. 1' }),
  statutoryLabelKey: 'test.dataset',
  precedence: floorThenPolicy as ParameterRules['precedence'],
};

const input = (gathered: readonly Candidate[], overrides: Partial<DecideInput> = {}): DecideInput => ({
  parameter: premium,
  date: ON,
  rules,
  statutory: { status: 'found', content: { minimum: '0.5' }, pin: PIN },
  gathered,
  ...overrides,
});

describe('decide', () => {
  it('statutory only: the dataset value wins, with its pin', () => {
    const result = decide(input([]));
    expect(result).toMatchObject({ status: 'resolved', value: '0.5', reasonKey: null, datasets: [PIN] });
    expect(result.winner).toMatchObject({ id: 'statutory', source: 'statutory', origin: { labelKey: 'test.dataset', reference: 'Test Act art. 1', pin: PIN } });
    expect(result.candidates.map(item => item.id)).toEqual(['statutory']);
  });

  it('a Company Policy that improves the floor wins, and the floor check passes', () => {
    const result = decide(input([candidate('company_policy:1', 'company_policy', '0.6')]));
    expect(result).toMatchObject({ status: 'resolved', value: '0.6', winner: { id: 'company_policy:1' } });
    expect(result.floorChecks).toEqual([{ candidateId: 'company_policy:1', bound: 'minimum', limit: '0.5', passed: true, reference: 'Test Act art. 1' }]);
    expect(result.candidates.map(item => item.source)).toEqual(['statutory', 'company_policy']);
  });

  it('a Company Policy below the floor is a floor violation, never a value', () => {
    const result = decide(input([candidate('company_policy:1', 'company_policy', '0.4')]));
    expect(result).toMatchObject({ status: 'needs_review', value: null, winner: null, reasonKey: 'huvela.rules.reasons.floor_violation' });
    expect(result.floorChecks).toEqual([expect.objectContaining({ candidateId: 'company_policy:1', passed: false, limit: '0.5' })]);
  });

  it('a pack that resolves to a candidate failing its floor is overruled', () => {
    const careless: ParameterRules = {
      ...rules,
      precedence: ({ candidates }) => ({
        status: 'resolved',
        winner: candidates[1]!.id,
        floorChecks: [{ candidateId: candidates[1]!.id, bound: 'minimum', limit: '0.5', passed: false, reference: 'Test Act art. 1' }],
      }),
    };
    expect(decide(input([candidate('company_policy:1', 'company_policy', '0.4')], { rules: careless }))).toMatchObject({
      status: 'needs_review',
      value: null,
      reasonKey: 'huvela.rules.reasons.floor_violation',
    });
  });

  it('two candidates the pack cannot rank give a conflict naming both', () => {
    const result = decide(input([
      candidate('agreement:a', 'collective_agreement', '0.6'),
      candidate('agreement:b', 'collective_agreement', '0.7'),
    ]));
    expect(result).toMatchObject({ status: 'conflict', value: null, conflict: ['agreement:a', 'agreement:b'], reasonKey: 'huvela.rules.reasons.conflict' });
  });

  it('no pack support gives unsupported, still listing the gathered candidates', () => {
    const result = decide(input([candidate('company_policy:1', 'company_policy', '0.6')], { rules: null }));
    expect(result).toMatchObject({ status: 'unsupported', value: null, reasonKey: 'huvela.rules.reasons.no_pack_support' });
    expect(result.candidates).toHaveLength(1);
  });

  it('a date beyond the dataset coverage gives stale_dataset, naming the release', () => {
    const result = decide(input([], { statutory: { status: 'stale_dataset', key: 'test.limits', release: '2026.1', coverageUntil: day('2027-12-31') } }));
    expect(result).toMatchObject({
      status: 'stale_dataset',
      value: null,
      reasonKey: 'huvela.rules.reasons.stale_dataset',
      stale: { key: 'test.limits', release: '2026.1', coverageUntil: '2027-12-31' },
    });
  });

  it('a dataset not in force on the date gives unsupported', () => {
    expect(decide(input([], { statutory: { status: 'unsupported', key: 'test.limits', reason: 'before_first_version' } }))).toMatchObject({
      status: 'unsupported',
      reasonKey: 'huvela.rules.reasons.no_statutory_value',
    });
  });

  it('nothing to choose from needs review', () => {
    const policyOnly: ParameterRules = { datasetKey: null, statutory: null, statutoryLabelKey: null, precedence: () => ({ status: 'resolved', winner: 'x', floorChecks: [] }) };
    expect(decide(input([], { rules: policyOnly, statutory: { status: 'none' } }))).toMatchObject({
      status: 'needs_review',
      reasonKey: 'huvela.rules.reasons.no_candidate',
      datasets: [],
    });
  });

  it('a winner that could not be typed needs review', () => {
    const first: ParameterRules = { ...rules, precedence: ({ candidates }) => ({ status: 'resolved', winner: candidates[1]!.id, floorChecks: [] }) };
    expect(decide(input([candidate('agreement:narrative', 'collective_agreement', null)], { rules: first }))).toMatchObject({
      status: 'needs_review',
      reasonKey: 'huvela.rules.reasons.untyped_candidate',
    });
  });

  it('refuses a candidate of the wrong type and a pack naming an unknown candidate', () => {
    expect(() => decide(input([candidate('company_policy:1', 'company_policy', 6)]))).toThrow(/not a rate value/);
    const lost: ParameterRules = { ...rules, precedence: () => ({ status: 'resolved', winner: 'nobody', floorChecks: [] }) };
    expect(() => decide(input([], { rules: lost }))).toThrow(/unknown candidate "nobody"/);
  });
});

describe('values', () => {
  it('normalises each type and refuses anything else on the field value', () => {
    expect(parseRuleValue('rate', ' 0.50 ')).toBe('0.5');
    expect(parseRuleValue('integer', 6)).toBe(6);
    expect(parseRuleValue('duration', 3150)).toBe(3150);
    expect(parseRuleValue('boolean', true)).toBe(true);
    for (const [type, raw] of [['rate', 0.5], ['rate', '-0.1'], ['rate', 'half'], ['integer', 1.5], ['integer', -1], ['duration', '60'], ['boolean', 'yes']] as const) {
      expect(() => parseRuleValue(type, raw), `${type} ${String(raw)}`).toThrow(expect.objectContaining({ code: 'invalid_input', details: { issues: [expect.objectContaining({ path: ['value'] })] } }));
    }
  });

  it('compares rates exactly', () => {
    expect(compareRuleValues('rate', '0.1', '0.10')).toBe(0);
    expect(compareRuleValues('rate', '0.333333333333333333', '0.333333333333333334')).toBe(-1);
    expect(compareRuleValues('integer', 12, 6)).toBe(1);
  });
});
