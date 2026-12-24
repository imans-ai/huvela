/**
 * The `br` Country Pack's rules for Collective Agreements (ADR 0005): the two instruments, the
 * legal limit on a term and a first applicability proposer. Pure. Source:
 * CLT, arts. 611 to 614; not legal advice.
 *
 * - **Instruments.** A CCT is signed by a workers' union and an employers' union and binds the
 *   category in its territory; an ACT is signed by a workers' union and one or more companies
 *   (CLT art. 611, § 1º). The resolver's `br` precedence reads the code: ACT over CCT on the
 *   same matter (art. 620).
 * - **Term.** An instrument states its term (art. 613, II) and lasts at most two years (art. 614,
 *   §3º); there is no ultra-activity (STF ADPF 323). A term with no end, or longer than two years, is
 *   refused.
 * - **Proposer, first version.** It reads only the Establishment and the category the scope
 *   declares: the ordinary rule is the category of the employer's preponderant activity (arts. 511
 *   and 581, §2º), but CNAE, actual activity and establishment are only
 *   evidence, so even a match is a proposal a person confirms. A scope line that declares a
 *   professional category is `uncertain`, because a differentiated category (art. 511, §3º) needs
 *   evidence about the person's function the people area does not hold yet.
 *
 * Awaiting specialist validation: the economic activity, the union's
 * territorial base and registration (CNES) and the differentiated categories are not read; the
 * relationship's kind (an intern or a director is no addressee of an employees' instrument)
 * is not available to the proposer yet; the date of legal effect between signature, deposit and
 * registration (art. 614, §1º) is not checked.
 */
import type { AgreementInstrument, AgreementIssue, ApplicabilityProposal, CoveredQuestion } from '../../../../kernel/rules';
import { LocalDate } from '../../../../kernel/time';

/** CLT art. 614, §3º: an instrument lasts at most two years. */
export const BR_MAXIMUM_TERM_YEARS = 2;

export const BR_INSTRUMENTS: readonly AgreementInstrument[] = [
  { code: 'cct', labelKey: 'huvela.pack.br.agreements.instruments.cct', level: 'category' },
  { code: 'act', labelKey: 'huvela.pack.br.agreements.instruments.act', level: 'enterprise' },
];

/** The limits of CLT arts. 613 and 614 on a term (inclusive dates). */
export function brCheckTerm(input: { instrument: string; validFrom: LocalDate; validTo: LocalDate | null }): AgreementIssue[] {
  if (!BR_INSTRUMENTS.some(item => item.code === input.instrument)) {
    return [{ field: 'instrument', ruleKey: 'huvela.pack.br.agreements.errors.unknown_instrument' }];
  }
  if (input.validTo === null) return [{ field: 'validTo', ruleKey: 'huvela.pack.br.agreements.errors.term_required' }];
  const lastDay = LocalDate.addDays(LocalDate.addYears(input.validFrom, BR_MAXIMUM_TERM_YEARS), -1);
  if (input.validTo > lastDay) {
    return [{ field: 'validTo', ruleKey: 'huvela.pack.br.agreements.errors.term_too_long', params: { lastDay, reference: 'CLT art. 614, §3º' } }];
  }
  return [];
}

/** A first proposer: the Establishment and the declared category; a person always confirms. */
export function brPropose(question: CoveredQuestion): ApplicabilityProposal {
  if (question.covering.some(line => line.category === null)) {
    return { outcome: 'applies', reasons: ['huvela.pack.br.agreements.reasons.establishment_in_scope'] };
  }
  return { outcome: 'uncertain', reasons: ['huvela.pack.br.agreements.reasons.category_needs_evidence'] };
}
