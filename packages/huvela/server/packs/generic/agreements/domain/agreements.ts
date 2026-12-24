/**
 * The `generic` Country Pack's rules for Collective Agreements: one instrument, no legal limit on a
 * term, and a proposer that reads only the scope: a covered Establishment applies unless the scope
 * declares a category, which a person must check. It knows no law, so it never refuses a term.
 */
import type { AgreementInstrument, AgreementIssue, ApplicabilityProposal, CoveredQuestion } from '../../../../kernel/rules';

export const GENERIC_INSTRUMENTS: readonly AgreementInstrument[] = [
  { code: 'collective', labelKey: 'huvela.agreements.instruments.collective', level: 'category' },
];

export function genericCheckTerm(input: { instrument: string }): AgreementIssue[] {
  if (!GENERIC_INSTRUMENTS.some(item => item.code === input.instrument)) return [{ field: 'instrument', ruleKey: 'huvela.agreements.errors.unknown_instrument' }];
  return [];
}

export function genericPropose(question: CoveredQuestion): ApplicabilityProposal {
  if (question.covering.some(line => line.category === null)) return { outcome: 'applies', reasons: ['huvela.agreements.reasons.establishment_in_scope'] };
  return { outcome: 'uncertain', reasons: ['huvela.agreements.reasons.category_needs_review'] };
}
