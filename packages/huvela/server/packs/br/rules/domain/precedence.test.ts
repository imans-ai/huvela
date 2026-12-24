/**
 * Golden cases of the `br` precedence functions of the example Rule Parameters. Each case cites the
 * law and article it follows and runs on the dataset `rules.examples`, version 2017.1 (in force
 * since Lei 13.467/2017, 2017-11-11). No rounding policy applies: the parameters are compared, not
 * computed.
 */
import { describe, expect, it } from 'vitest';
import type { Candidate, PrecedenceInput, RuleParameter } from '../../../../kernel/rules';
import { LocalDate } from '../../../../kernel/time';
import { BR_RULES_EXAMPLES_2017, type BrRulesExamples } from './examples-dataset';
import { hourBankWindowPrecedence, hourBankWindowStatutory, overtimePremiumPrecedence, overtimePremiumStatutory } from './precedence';

const ON = LocalDate.parse('2026-11-14');
const premium: RuleParameter = { key: 'worktime.overtime_premium', type: 'rate', unit: 'fraction', labelKey: 'x', qualifiers: {}, example: true };
const window: RuleParameter = { key: 'worktime.hour_bank_window', type: 'integer', unit: 'month', labelKey: 'x', qualifiers: {}, example: true };

function candidate(id: string, source: Candidate['source'], value: Candidate['value'], facts: Candidate['facts'] = {}): Candidate {
  return {
    id,
    source,
    value,
    validFrom: LocalDate.parse('2026-01-01'),
    validTo: null,
    origin: { labelKey: 'x', label: null, reference: null, pin: null, recordId: null, versionId: null, recordedAt: null },
    facts,
  };
}

const statutoryPremium = candidate('statutory', 'statutory', overtimePremiumStatutory(BR_RULES_EXAMPLES_2017).value);
const statutoryWindow = candidate('statutory', 'statutory', hourBankWindowStatutory(BR_RULES_EXAMPLES_2017).value);

const premiumInput = (...others: Candidate[]): PrecedenceInput<BrRulesExamples> => ({
  parameter: premium,
  date: ON,
  candidates: [statutoryPremium, ...others],
  statutory: BR_RULES_EXAMPLES_2017,
});

const windowInput = (...others: Candidate[]): PrecedenceInput<BrRulesExamples> => ({
  parameter: window,
  date: ON,
  candidates: [statutoryWindow, ...others],
  statutory: BR_RULES_EXAMPLES_2017,
});

describe('br overtime premium (rules.examples 2017.1)', () => {
  it('the law alone: 50% (CF art. 7º, XVI; CLT art. 59, §1º)', () => {
    expect(overtimePremiumStatutory(BR_RULES_EXAMPLES_2017)).toEqual({ value: '0.5', reference: 'CF art. 7º, XVI; CLT art. 59, §1º; CLT art. 611-B' });
    expect(overtimePremiumPrecedence(premiumInput())).toEqual({ status: 'resolved', winner: 'statutory', floorChecks: [] });
  });

  it('a Company Policy of 60% improves the legal floor and wins (CLT art. 444)', () => {
    expect(overtimePremiumPrecedence(premiumInput(candidate('policy', 'company_policy', '0.6')))).toEqual({
      status: 'resolved',
      winner: 'policy',
      floorChecks: [{ candidateId: 'policy', bound: 'minimum', limit: '0.5', passed: true, reference: 'CF art. 7º, XVI; CLT art. 59, §1º; CLT art. 611-B' }],
    });
  });

  it('a Company Policy of 40% is below the floor: never applied (CF art. 7º, XVI)', () => {
    const decision = overtimePremiumPrecedence(premiumInput(candidate('policy', 'company_policy', '0.4')));
    expect(decision).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation' });
    expect(decision.floorChecks).toEqual([expect.objectContaining({ candidateId: 'policy', passed: false })]);
  });

  it('an ACT clause of 40% is refused like any other source (CLT art. 611-B)', () => {
    expect(overtimePremiumPrecedence(premiumInput(candidate('act', 'collective_agreement', '0.4', { instrument: 'act' }))))
      .toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation' });
  });

  it('an ACT of 75% prevails over a CCT of 60% on the same matter (CLT art. 620)', () => {
    expect(overtimePremiumPrecedence(premiumInput(
      candidate('cct', 'collective_agreement', '0.6', { instrument: 'cct' }),
      candidate('act', 'collective_agreement', '0.75', { instrument: 'act' }),
    ))).toMatchObject({ status: 'resolved', winner: 'act' });
  });

  it('a Company Policy of 55% under a CCT of 60%: the CCT governs, the policy does not lower it', () => {
    expect(overtimePremiumPrecedence(premiumInput(
      candidate('cct', 'collective_agreement', '0.6', { instrument: 'cct' }),
      candidate('policy', 'company_policy', '0.55'),
    ))).toMatchObject({ status: 'resolved', winner: 'cct' });
  });

  it('two CCTs with different premiums are a conflict for a person (CLT art. 620 decides only ACT over CCT)', () => {
    expect(overtimePremiumPrecedence(premiumInput(
      candidate('cct-a', 'collective_agreement', '0.6', { instrument: 'cct' }),
      candidate('cct-b', 'collective_agreement', '0.7', { instrument: 'cct' }),
    ))).toMatchObject({ status: 'conflict', between: ['cct-a', 'cct-b'] });
  });

  it('a Company Policy and an individual agreement both above the base, differing: a conflict', () => {
    expect(overtimePremiumPrecedence(premiumInput(
      candidate('policy', 'company_policy', '0.6'),
      candidate('individual', 'individual_agreement', '0.7'),
    ))).toMatchObject({ status: 'conflict', between: ['policy', 'individual'] });
  });

  it('a narrative clause forces review', () => {
    expect(overtimePremiumPrecedence(premiumInput(candidate('cct', 'collective_agreement', null, { instrument: 'cct' }))))
      .toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.untyped_candidate' });
  });
});

describe('br hour-bank compensation window (rules.examples 2017.1)', () => {
  it('without an agreement there is no hour bank: 0 months (CLT art. 59, §§2º, 5º e 6º)', () => {
    expect(hourBankWindowPrecedence(windowInput())).toEqual({ status: 'resolved', winner: 'statutory', floorChecks: [] });
    expect(statutoryWindow.value).toBe(0);
  });

  it('a Company Policy may only set compensation in the same month (CLT art. 59, §6º)', () => {
    expect(hourBankWindowPrecedence(windowInput(candidate('policy', 'company_policy', 1)))).toMatchObject({ status: 'resolved', winner: 'policy' });
    const decision = hourBankWindowPrecedence(windowInput(candidate('policy', 'company_policy', 6)));
    expect(decision).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation' });
    expect(decision.floorChecks).toEqual([{ candidateId: 'policy', bound: 'maximum', limit: 1, passed: false, reference: 'CLT art. 59, §§2º, 5º e 6º; CLT art. 611-A, II' }]);
  });

  it('an individual written agreement allows up to six months and governs over the policy (CLT art. 59, §5º)', () => {
    expect(hourBankWindowPrecedence(windowInput(candidate('policy', 'company_policy', 1), candidate('individual', 'individual_agreement', 6))))
      .toMatchObject({ status: 'resolved', winner: 'individual' });
    expect(hourBankWindowPrecedence(windowInput(candidate('individual', 'individual_agreement', 7))))
      .toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation' });
  });

  it('a Collective Agreement allows up to one year (CLT art. 59, §2º; art. 611-A, II), an ACT over a CCT (art. 620)', () => {
    expect(hourBankWindowPrecedence(windowInput(
      candidate('individual', 'individual_agreement', 6),
      candidate('cct', 'collective_agreement', 12, { instrument: 'cct' }),
      candidate('act', 'collective_agreement', 9, { instrument: 'act' }),
    ))).toMatchObject({ status: 'resolved', winner: 'act' });
    expect(hourBankWindowPrecedence(windowInput(candidate('cct', 'collective_agreement', 18, { instrument: 'cct' }))))
      .toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.floor_violation' });
  });
});
