/**
 * Deduction Authorisations as pure rules (CLT arts. 462 and 578; not legal advice). No I/O.
 *
 * - Every deduction needs a legal basis: the law, a court order, the worker's own authorisation, an
 *   adhesion to a plan, a collective clause, a proven advance or a government instruction (the
 *   consigned credit of the "Crédito do Trabalhador"). A deduction is never "consent" by default.
 * - Each basis needs its own evidence: none for the law; the clause version for a collective
 *   clause; a Document for every other one (the court order, the signed authorisation, the plan
 *   adhesion, the advance's receipt, the government's report).
 * - A court order and a government instruction name a reference (the case or contract number); a
 *   court order and a consigned credit pay a third party, so they name a Payee before they apply.
 * - A limit is an amount, a rate of base pay, or the pack's set-off cap; none for the law.
 * - The state on a date: `active` from `validFrom` until `validUntil` (exclusive end: the last day
 *   it covers is the day before) or until the day it was revoked or opposed; `expired` after its
 *   validity; `revoked` and `opposed` from the day they ended it.
 */

export const BASES = ['law', 'court_order', 'individual_authorisation', 'plan_adhesion', 'collective_clause', 'proven_advance', 'government_instruction'] as const;
export type Basis = (typeof BASES)[number];

export const LIMIT_KINDS = ['none', 'amount', 'rate', 'set_off_cap'] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

/** The stored state: what a command decided. `expired` is computed on a date. */
export const STORED_STATES = ['active', 'revoked', 'opposed'] as const;
export type StoredState = (typeof STORED_STATES)[number];

export const AUTHORISATION_STATES = ['active', 'revoked', 'opposed', 'expired', 'not_yet'] as const;
export type AuthorisationState = (typeof AUTHORISATION_STATES)[number];

/** How an Opposition Record was received (in one step, by the worker or by HR, with no approval). */
export const OPPOSITION_CHANNELS = ['in_person', 'letter', 'email', 'union', 'huvela', 'other'] as const;
export type OppositionChannel = (typeof OPPOSITION_CHANNELS)[number];

const KEY = 'huvela.pay.authorisations.errors';
const DECIMAL = /^\d{1,12}(?:\.\d{1,6})?$/;

/** What a basis requires besides its own code. */
export interface BasisRule {
  readonly evidence: 'none' | 'document' | 'clause';
  readonly reference: boolean;
  readonly payee: boolean;
  /** Whether a limit must be stated (the worker's own authorisation and a plan adhesion are bounded). */
  readonly limit: boolean;
}

export const BASIS_RULES: Readonly<Record<Basis, BasisRule>> = {
  law: { evidence: 'none', reference: false, payee: false, limit: false },
  court_order: { evidence: 'document', reference: true, payee: true, limit: false },
  individual_authorisation: { evidence: 'document', reference: false, payee: false, limit: true },
  plan_adhesion: { evidence: 'document', reference: false, payee: false, limit: false },
  collective_clause: { evidence: 'clause', reference: false, payee: false, limit: false },
  proven_advance: { evidence: 'document', reference: false, payee: false, limit: true },
  government_instruction: { evidence: 'document', reference: true, payee: true, limit: false },
};

/** An issue of a proposed authorisation: the field and the copy key. */
export interface BasisIssue {
  readonly field: readonly string[];
  readonly labelKey: string;
}

/** A proposed authorisation, as the command shapes it. */
export interface ProposedAuthorisation {
  readonly basis: string;
  readonly evidenceDocumentId: string | null;
  readonly clauseVersionId: string | null;
  readonly reference: string | null;
  readonly limitKind: string;
  readonly limitAmount: string | null;
  readonly limitRate: string | null;
  readonly validFrom: string;
  readonly validUntil: string | null;
}

/**
 * The legal basis check of a deduction: a known basis with the evidence, reference and limit it
 * needs, a limit of the right shape, and a validity that ends after it starts. Every issue names
 * its field.
 */
export function checkBasis(input: ProposedAuthorisation): BasisIssue[] {
  const issues: BasisIssue[] = [];
  const issue = (field: string, rule: string) => issues.push({ field: [field], labelKey: `${KEY}.${rule}` });
  if (!(BASES as readonly string[]).includes(input.basis)) {
    issue('basis', 'basis_required');
    return issues;
  }
  const rule = BASIS_RULES[input.basis as Basis];
  if (rule.evidence === 'document' && !input.evidenceDocumentId) issue('evidenceDocumentId', 'evidence_required');
  if (rule.evidence === 'clause' && !input.clauseVersionId) issue('clauseVersionId', 'clause_required');
  if (rule.evidence !== 'clause' && input.clauseVersionId) issue('clauseVersionId', 'clause_not_for_basis');
  if (rule.reference && !input.reference?.trim()) issue('reference', 'reference_required');
  if (!(LIMIT_KINDS as readonly string[]).includes(input.limitKind)) issue('limitKind', 'limit_kind');
  else if (input.limitKind === 'none' && rule.limit) issue('limitKind', 'limit_required');
  else if (input.limitKind === 'amount' && !(input.limitAmount && DECIMAL.test(input.limitAmount) && Number(input.limitAmount) > 0)) issue('limitAmount', 'limit_amount');
  else if (input.limitKind === 'rate' && !(input.limitRate && DECIMAL.test(input.limitRate) && Number(input.limitRate) > 0 && Number(input.limitRate) <= 1)) issue('limitRate', 'limit_rate');
  if (input.validUntil !== null && input.validUntil <= input.validFrom) issue('validUntil', 'validity');
  return issues;
}

/** The state of an authorisation on a date, from what was stored. */
export function stateOn(input: { state: StoredState; validFrom: string; validUntil: string | null; endedOn: string | null }, date: string): AuthorisationState {
  if (date < input.validFrom) return 'not_yet';
  if (input.state !== 'active' && input.endedOn !== null && date >= input.endedOn) return input.state;
  if (input.validUntil !== null && date >= input.validUntil) return 'expired';
  return 'active';
}

/** Whether a deduction may be made on a date under an authorisation in this state. */
export const covers = (state: AuthorisationState): boolean => state === 'active';

/**
 * The day an Opposition Record takes effect on the deductions it reaches: at once, from the day it
 * was received, never retroactively before the authorisation started.
 */
export function oppositionEffect(receivedOn: string, authorisationFrom: string): string {
  return receivedOn > authorisationFrom ? receivedOn : authorisationFrom;
}
