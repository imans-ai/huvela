/**
 * Golden cases: an enterprise-level agreement (ACT) and a category-level one (CCT) on the same Rule
 * Parameter, through the `br` precedence functions of the rules module (dataset `rules.examples`,
 * version 2017.1; no rounding policy applies: values are compared, not computed). Each case cites
 * the article it follows. Not legal advice.
 */
import { describe, expect, it } from 'vitest';
import type { Candidate, PrecedenceInput, RuleParameter } from '../../../../kernel/rules';
import { LocalDate } from '../../../../kernel/time';
import { BR_RULES_EXAMPLES_2017, type BrRulesExamples } from '../../rules/domain/examples-dataset';
import { hourBankWindowPrecedence, hourBankWindowStatutory, overtimePremiumPrecedence, overtimePremiumStatutory } from '../../rules/domain/precedence';

const ON = LocalDate.parse('2026-11-14');
const premium: RuleParameter = { key: 'worktime.overtime_premium', type: 'rate', unit: 'fraction', labelKey: 'x', qualifiers: {}, example: true };
const window: RuleParameter = { key: 'worktime.hour_bank_window', type: 'integer', unit: 'month', labelKey: 'x', qualifiers: {}, example: true };

/** A clause candidate as the agreements source builds it: the instrument in its facts. */
function clause(id: string, instrument: 'act' | 'cct', value: Candidate['value']): Candidate {
  return {
    id,
    source: 'collective_agreement',
    value,
    validFrom: LocalDate.parse('2026-01-01'),
    validTo: LocalDate.parse('2027-01-01'),
    origin: { labelKey: 'huvela.agreements.sources.collective_agreement', label: instrument.toUpperCase(), reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
    facts: { instrument },
  };
}

const statutory = (value: Candidate['value']): Candidate => ({ ...clause('statutory', 'cct', value), source: 'statutory', facts: {} });

const input = (parameter: RuleParameter, law: Candidate['value'], ...others: Candidate[]): PrecedenceInput<BrRulesExamples> => ({
  parameter,
  date: ON,
  candidates: [statutory(law), ...others],
  statutory: BR_RULES_EXAMPLES_2017,
});

const lawPremium = overtimePremiumStatutory(BR_RULES_EXAMPLES_2017).value;
const lawWindow = hourBankWindowStatutory(BR_RULES_EXAMPLES_2017).value;

describe('ACT and CCT on the same matter (CLT art. 620)', () => {
  it('overtime premium: the ACT (75%) prevails over the CCT (60%), both above the 50% floor', () => {
    expect(overtimePremiumPrecedence(input(premium, lawPremium, clause('cct', 'cct', '0.6'), clause('act', 'act', '0.75')))).toMatchObject({ status: 'resolved', winner: 'act' });
  });

  it('overtime premium: the ACT prevails even when it is lower than the CCT, because art. 620 is not "most favourable"', () => {
    expect(overtimePremiumPrecedence(input(premium, lawPremium, clause('cct', 'cct', '0.8'), clause('act', 'act', '0.6')))).toMatchObject({ status: 'resolved', winner: 'act' });
  });

  it('overtime premium: an ACT below 50% is never applied (CF art. 7º, XVI; CLT art. 611-B)', () => {
    const decision = overtimePremiumPrecedence(input(premium, lawPremium, clause('cct', 'cct', '0.6'), clause('act', 'act', '0.4')));
    expect(decision).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation' });
    expect(decision.floorChecks).toEqual(expect.arrayContaining([expect.objectContaining({ candidateId: 'act', passed: false, limit: '0.5' })]));
  });

  it('hour-bank window: the ACT (6 months) prevails over the CCT (12 months), within the collective maximum of a year (CLT art. 59, §2º; art. 611-A, II)', () => {
    expect(hourBankWindowPrecedence(input(window, lawWindow, clause('cct', 'cct', 12), clause('act', 'act', 6)))).toMatchObject({ status: 'resolved', winner: 'act' });
  });

  it('the CCT governs when no ACT treats the matter (art. 620 needs the same matter)', () => {
    expect(hourBankWindowPrecedence(input(window, lawWindow, clause('cct', 'cct', 12)))).toMatchObject({ status: 'resolved', winner: 'cct' });
  });

  it('two CCTs that disagree are a conflict a person resolves', () => {
    expect(overtimePremiumPrecedence(input(premium, lawPremium, clause('cct-a', 'cct', '0.6'), clause('cct-b', 'cct', '0.7')))).toMatchObject({ status: 'conflict', between: ['cct-a', 'cct-b'] });
  });

  it('an ACT clause that could not be typed forces review ("não automatizar uma cláusula ambígua")', () => {
    expect(overtimePremiumPrecedence(input(premium, lawPremium, clause('cct', 'cct', '0.6'), clause('act', 'act', null)))).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.untyped_candidate' });
  });
});
