/**
 * The `br` Country Pack's implementation of the `compensation.variable` port.
 */
import { type VariablePackPort, variablePackPort } from '../../../areas/compensation/ports';
import { implementPort } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { br } from '../pack';

/** Lei 10.101/2000 arts. 2 and 3; see compliance-br/beneficios-e-remuneracao-indireta.md §3.6.
 * Specialist review is still required for committee/notice sufficiency, the civil-quarter
 * interpretation, advance timing and application of TST Súmula 451 by termination reason.
 */
export const brVariableRules: VariablePackPort = {
  natures: ['salary', 'non_salary_award', 'profit_sharing'],
  defaultNature: kind => kind === 'profit_sharing' ? 'profit_sharing' : 'salary',
  reviewPlanVersion(input) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const { classification, instrument } = input;
    const plr = input.kind === 'profit_sharing';
    if (plr !== (classification.nature === 'profit_sharing')
      || (input.kind === 'commission' && classification.nature !== 'salary')) errors.push('invalid_nature');
    // CLT art. 457 §§2 and 4: a prêmio is a liberality for superior performance.
    if (classification.nature === 'non_salary_award' && !(
      classification.ordinaryBar?.trim() && classification.superiorResult?.trim() && classification.liberality?.trim() && classification.evidence
    )) errors.push('award_evidence_required');
    if (!plr) return { status: 'reviewed', errors, warnings };
    if (!instrument?.parties.length || !instrument.rulesDocument || !instrument.filingEvidence
      || instrument.from > input.from || instrument.to < input.to
      || (instrument.kind === 'joint_committee' && !instrument.unionRepresentative?.trim() && !instrument.unionNotice)
      || (instrument.kind === 'collective_agreement' && !instrument.clauseVersion)) errors.push('plr_instrument_required');
    if (instrument) {
      const final = input.payments.at(-1);
      if (input.payments.some(payment => payment < instrument.signedOn)) errors.push('payment_before_signature');
      if (final && LocalDate.daysBetween(instrument.signedOn, final) < 90) errors.push('plr_signature_90_days');
      if (instrument.signedOn > input.from) warnings.push('signed_after_period_start');
    }
    if (input.categories.includes('health_safety')) errors.push('plr_health_safety_measure');
    if (input.excludeLeavers) warnings.push('plr_leavers_excluded');
    return { status: 'reviewed', errors, warnings };
  },
  reviewAwardRun({ nature, payment, otherPayments }) {
    const errors: string[] = [];
    if (nature === 'profit_sharing') {
      if (otherPayments.filter(other => other.slice(0, 4) === payment.slice(0, 4)).length >= 2) errors.push('plr_payment_frequency');
      if (otherPayments.some((other) => {
        const [earlier, later] = other < payment ? [other, payment] : [payment, other];
        return LocalDate.addMonths(earlier, 3) > later;
      })) errors.push('plr_payment_interval');
    }
    return { status: 'reviewed', errors, warnings: [] };
  },
};

export const brVariable = implementPort(br, variablePackPort, brVariableRules, { level: 'partial' });
