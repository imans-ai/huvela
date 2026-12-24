/**
 * The Brazilian rules of the `people` area's Movements, chains and terms (ADR 0015 item 4), over
 * the parameters of the dataset `people.movement-rules` in force on the fact date. The pack
 * reviews; it never routes, never ends or changes a relationship by itself, and never states a
 * legal conclusion where a specialist is needed: each such point is a documented reading with its
 * `needs-validation` marker.
 *
 * - `reviewMovement`: the written agreement of a contract change (CLT art. 468) as an Acceptance of
 *   the amendment; the consent to a transfer to another municipality (art. 469); a Function of
 *   trust without the 40% differential (art. 62, II), or unchecked while no pay is recorded;
 *   demotion and pay reduction; the term rules on an extension; the S-2206 deadline; whether a
 *   missing signature blocks.
 * - `reviewActing`: the substitution-pay warning of an Acting Manager (TST Súmula 159; art. 450).
 * - `checkTerm`: the longest term and the extensions of each contract subtype.
 * - `validateChain`: a fixed term within six months of another (art. 452), the 18-month quarantine
 *   of a former employee placed back as an outsourced worker (Lei 6.019/1974 art. 5-D), and a
 *   temporary worker returning to the same client inside 90 days (Lei 6.019/1974 art. 10 § 5).
 * - `vetoNumberCorrection`: the Registration Number of an employee is presumed transmitted from the
 *   start date.
 * - `filingDeadline`: the 15th of the month after the change (S-2206 and S-2205).
 *
 * Sources: CLT, Lei 6.019/1974 and the eSocial S-1.3 layout. Not legal advice.
 */
import type {
  ActingAppointmentProposal, ChainLink, ChainVerdict, MovementProposal, PlaceOfWork, ReviewContext, ReviewFinding,
} from '../../../areas/people/ports';
import { LocalDate } from '../../../kernel/time';

const KEY = 'huvela.pack.br.people.rules';

/** The limits of one contract subtype; `fixed_term` is the CLT fixed term without a subtype. */
export type TermLimit = {
  readonly subtype: string;
  readonly maxMonths: number | null;
  readonly maxDays: number | null;
  /** The first term, before any extension, when it is shorter than the whole (temporary work). */
  readonly initialMaxDays: number | null;
  /** How many extensions are allowed; `null`: no limit. */
  readonly maxExtensions: number | null;
  readonly source: string;
};

/** The parameters of the rules, one version per period of the law (dataset `people.movement-rules`). */
export type MovementRulesContent = {
  readonly termLimits: readonly TermLimit[];
  /** The subtypes art. 452 counts as fixed terms of the CLT. */
  readonly successionSubtypes: readonly string[];
  /** CLT art. 452: a fixed term within this many months of another becomes indefinite. */
  readonly successionMonths: number;
  /** Lei 6.019/1974 art. 10 § 5: days after the end before a temporary worker returns to the same client. */
  readonly temporaryReturnDays: number;
  /** Lei 6.019/1974 art. 5-D: months a former employee may not work for the employer through a contractor. */
  readonly outsourcingQuarantineMonths: number;
  /** CLT art. 62, II and sole paragraph: the pay of a position of trust is at least this much above the effective pay. */
  readonly trustDifferentialPercent: number;
  /** The day of the following month by which S-2206 and S-2205 are due. */
  readonly filingDay: number;
};

/** The contract terms as the rules read them. */
type Terms = {
  readonly contractType?: string | null;
  readonly contractSubtype?: string | null;
  readonly plannedEnd?: LocalDate | null;
  readonly extensions?: readonly unknown[];
};

const finding = (code: string, field?: readonly string[], params?: Readonly<Record<string, string | number>>): ReviewFinding => ({
  code: `br.${code}`,
  labelKey: `${KEY}.findings.${code}`,
  ...(field ? { field } : {}),
  ...(params ? { params } : {}),
});

const subtypeKey = (subtype: string | null | undefined): string => subtype ?? 'fixed_term';

/** The limit of a subtype, or `undefined` when the pack sets none. */
export const limitOf = (rules: MovementRulesContent, subtype: string | null | undefined): TermLimit | undefined =>
  rules.termLimits.find(item => item.subtype === subtypeKey(subtype));

/** Whether a term from `start` to its last day `plannedEnd` is longer than `months` and `days` (counted as the core counts). */
function longerThan(start: LocalDate, plannedEnd: LocalDate, months: number | null, days: number | null): boolean {
  const afterMonths = months ? LocalDate.addMonths(start, months) : start;
  const limit = LocalDate.addDays(days ? LocalDate.addDays(afterMonths, days) : afterMonths, -1);
  return LocalDate.compare(plannedEnd, limit) > 0;
}

/**
 * The term rules of a fixed term (CLT arts. 443, 445, 451; art. 428 § 3; Lei 11.788/2008 art. 11;
 * Lei 6.019/1974 art. 10): the planned end is refused beyond the longest term from its first day,
 * a temporary contract's first term beyond its own limit, and an extension beyond those allowed
 * (a trial and a CLT fixed term once; an apprenticeship never).
 */
// needs-validation: br.people.term-extensions
export function checkTerm(rules: MovementRulesContent, term: { subtype: string | null; start: LocalDate; plannedEnd: LocalDate; extensions: number }): ReviewFinding[] {
  const limit = limitOf(rules, term.subtype);
  if (!limit) return [];
  const out: ReviewFinding[] = [];
  const params = { subtype: subtypeKey(term.subtype), source: limit.source };
  if (longerThan(term.start, term.plannedEnd, limit.maxMonths, limit.maxDays)) out.push(finding('term_too_long', ['plannedEnd'], params));
  else if (term.extensions === 0 && limit.initialMaxDays !== null && longerThan(term.start, term.plannedEnd, null, limit.initialMaxDays)) out.push(finding('first_term_too_long', ['plannedEnd'], params));
  if (limit.maxExtensions !== null && term.extensions > limit.maxExtensions) out.push(finding(limit.maxExtensions === 0 ? 'extension_not_allowed' : 'too_many_extensions', ['plannedEnd'], params));
  return out;
}

/** What a review of the pack returns, before the pins are added. */
export interface RulesReview {
  readonly errors: readonly ReviewFinding[];
  readonly warnings: readonly ReviewFinding[];
  readonly acceptances: readonly { readonly code: string; readonly labelKey: string; readonly blocking: boolean }[];
  readonly deadlines: readonly { readonly code: string; readonly labelKey: string; readonly due: LocalDate }[];
}

/** The document a Movement's Acceptance is given on: its contract amendment. */
export const AMENDMENT = 'contract_amendment';

/** The day a filing is due: the `filingDay` of the month after the change (S-2206, S-2205). */
// needs-validation: br.people.filing-deadlines
export function filingDeadline(rules: MovementRulesContent, changedOn: LocalDate): LocalDate {
  const next = LocalDate.addMonths(LocalDate.startOfMonth(changedOn), 1);
  const { year, month } = LocalDate.parts(next);
  return LocalDate.of(year, month, Math.min(rules.filingDay, LocalDate.daysInMonth(year, month)));
}

/** The personal-data filing (S-2205) of a change of personal data on a date. */
export function personalDataFiling(rules: MovementRulesContent, changedOn: LocalDate): { readonly code: string; readonly labelKey: string; readonly due: LocalDate } {
  return { code: 'br.esocial.s2205', labelKey: `${KEY}.deadlines.s2205`, due: filingDeadline(rules, changedOn) };
}

const record = (value: unknown): Readonly<Record<string, unknown>> | null => (value && typeof value === 'object' ? value as Readonly<Record<string, unknown>> : null);
const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** A decimal amount as a scaled integer (four places), or `null` when it is not one. */
function amountOf(value: unknown): bigint | null {
  const text = typeof value === 'number' ? String(value) : textOf(value);
  const match = text === null ? null : /^(\d+)(?:\.(\d{1,4}))?$/.exec(text);
  if (!match) return null;
  return BigInt(match[1]!) * 10_000n + BigInt((match[2] ?? '').padEnd(4, '0'));
}

/** The base pay amounts before and after, when a pay fact group recorded them. */
function payOf(proposal: MovementProposal): { before: bigint; after: bigint } | null {
  const after = amountOf(record(proposal.changes.base_pay)?.amount ?? record(proposal.before.base_pay)?.amount);
  const before = amountOf(record(proposal.before.base_pay)?.amount);
  return after === null || before === null ? null : { before, after };
}

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036F]/g, '').trim().toLowerCase();

/**
 * Whether a change of the place of work changes the municipality: by the official code when both
 * places have one, else by city and state; `unknown` when neither can be compared.
 */
export function municipalityChange(places: { readonly before: PlaceOfWork | null; readonly after: PlaceOfWork | null }): 'same' | 'changed' | 'unknown' {
  const { before, after } = places;
  if (!before || !after) return 'unknown';
  if (before.municipalityCode && after.municipalityCode) return before.municipalityCode === after.municipalityCode ? 'same' : 'changed';
  if (before.city && after.city) {
    const subdivisions = before.subdivision && after.subdivision ? fold(before.subdivision) === fold(after.subdivision) : true;
    return fold(before.city) === fold(after.city) && subdivisions ? 'same' : 'changed';
  }
  return before.establishmentId === after.establishmentId ? 'same' : 'unknown';
}

/** Whether the contract-change filing (S-2206) follows a Movement: what it changes is in the employment contract. */
// needs-validation: br.people.establishment-change-filing
function changesContract(proposal: MovementProposal): boolean {
  const { changes, before } = proposal;
  if (changes.contract_terms !== undefined || changes.base_pay !== undefined || changes.schedule !== undefined) return true;
  const assignment = record(changes.assignment);
  const was = record(before.assignment);
  if (assignment && (assignment.jobId !== was?.jobId || (assignment.functionJobId ?? null) !== (was?.functionJobId ?? null))) return true;
  const setting = record(changes.work_setting);
  return setting !== null && setting.establishmentId !== record(before.work_setting)?.establishmentId;
}

/** The review of a Movement (ADR 0015 item 4), without its pins. */
export function reviewMovement(rules: MovementRulesContent, proposal: MovementProposal, context: ReviewContext): RulesReview {
  const errors: ReviewFinding[] = [];
  const warnings: ReviewFinding[] = [];
  const { type, changes, before, effectiveDate } = proposal;
  if (type === 'termination' || type === 'reinstatement') return { errors, warnings, acceptances: [], deadlines: [] };

  // The term rules. A hire's longest term is already refused by the relationship core from the same
  // limits; the pack adds the first term of temporary work, and on a later Movement counts the term
  // from its first day and its extensions.
  const terms = record(changes.contract_terms) as Terms | null;
  const was = type === 'hire' ? null : record(before.contract_terms) as Terms | null;
  if (terms?.contractType === 'fixed_term' && terms.plannedEnd) {
    const continuing = was?.contractType === 'fixed_term' && (was.contractSubtype ?? null) === (terms.contractSubtype ?? null);
    const start = continuing ? (context.start ?? effectiveDate) : effectiveDate;
    const extensions = continuing ? (terms.extensions?.length ?? 0) : 0;
    const found = checkTerm(rules, { subtype: terms.contractSubtype ?? null, start, plannedEnd: terms.plannedEnd, extensions });
    errors.push(...found.filter(item => !(type === 'hire' && item.code === 'br.term_too_long')));
  }
  if (was?.contractType === 'indefinite' && terms?.contractType === 'fixed_term') warnings.push(finding('indefinite_to_fixed', ['contract_terms', 'contractType']));

  // A reduction of pay (CF art. 7, VI) and a demotion (CLT art. 468) are harmful changes.
  const pay = payOf(proposal);
  const reduced = pay !== null && pay.after < pay.before;
  if (reduced) warnings.push(finding('pay_reduction', ['base_pay']));
  if (proposal.reasonClass === 'demotion') warnings.push(finding('demotion'));

  // A Function of trust (art. 62, II): at least 40% above the effective pay, checked only when pay is recorded.
  // needs-validation: br.people.position-of-trust
  const assignment = record(changes.assignment) ?? record(before.assignment);
  const functionJobId = textOf(assignment?.functionJobId);
  const heldFunction = textOf(record(before.assignment)?.functionJobId);
  if (type !== 'hire' && functionJobId !== null && functionJobId !== heldFunction) {
    if (pay === null) warnings.push(finding('trust_differential_unchecked', ['assignment', 'functionJobId'], { percent: rules.trustDifferentialPercent }));
    else if (pay.after * 100n < pay.before * BigInt(100 + rules.trustDifferentialPercent)) warnings.push(finding('trust_differential_short', ['assignment', 'functionJobId'], { percent: rules.trustDifferentialPercent }));
  }

  // The written agreement of a contract change (art. 468) and the consent to a transfer that changes
  // the domicile (art. 469), read as a change of the municipality of work; a Function of trust is
  // the exception of art. 469 § 1. One Acceptance per Movement, given on its amendment.
  // needs-validation: br.people.written-agreement
  // needs-validation: br.people.domicile-change
  const amendment = type !== 'hire' && (changes.contract_terms !== undefined || reduced || proposal.reasonClass === 'demotion');
  const moved = proposal.placeOfWork ? municipalityChange(proposal.placeOfWork) : 'same';
  const transfer = moved !== 'same';
  if (moved === 'unknown') warnings.push(finding('domicile_unknown', ['work_setting']));
  if (transfer && functionJobId !== null) warnings.push(finding('transfer_exception_trust', ['work_setting']));
  const acceptances: RulesReview['acceptances'][number][] = [];
  if (amendment || transfer) {
    // Whether a missing signature blocks: it does until the effective date arrives; from then it is a warning.
    // needs-validation: br.people.signature-block
    const arrived = context.today !== undefined && context.today !== null && LocalDate.compare(effectiveDate, context.today) <= 0;
    const needed = amendment || functionJobId === null;
    acceptances.push({ code: AMENDMENT, labelKey: `${KEY}.acceptances.${transfer ? 'transfer_consent' : 'amendment'}`, blocking: needed && !arrived });
    if (arrived) warnings.push(finding('signature_after_start'));
  }

  // The contract-change filing, due the 15th of the following month (for the obligations area).
  const deadlines = type !== 'hire' && changesContract(proposal)
    ? [{ code: 'br.esocial.s2206', labelKey: `${KEY}.deadlines.s2206`, due: filingDeadline(rules, effectiveDate) }]
    : [];
  return { errors, warnings, acceptances, deadlines };
}

/**
 * The review of an Acting Manager appointment: while the substitution is not merely occasional the
 * substitute is owed the pay of the one substituted (TST Súmula 159, I), and goes back to the former
 * position when it ends (CLT art. 450). Only employees have a CLT pay.
 */
// needs-validation: br.people.substitution-pay
export function reviewActing(proposal: ActingAppointmentProposal): RulesReview {
  const warnings = proposal.kind === 'employee' ? [finding('substitution_pay')] : [];
  return { errors: [], warnings, acceptances: [], deadlines: [] };
}

const isTemporary = (link: ChainLink) => link.contractSubtype === 'temporary' || link.category === '106';
const isCltFixedTerm = (rules: MovementRulesContent, link: ChainLink) =>
  link.contractType === 'fixed_term' && rules.successionSubtypes.includes(subtypeKey(link.contractSubtype));

/**
 * The chain rules of Brazil: `block` a temporary worker returning to the same client inside the
 * interval; `warn` a fixed term within six months of another fixed term with the same employer and
 * a former employee placed back through a contractor inside the quarantine; `ok` otherwise. A rule
 * whose facts are missing warns that it could not check.
 */
// needs-validation: br.people.fixed-term-succession
// needs-validation: br.people.rehire-quarantine
// needs-validation: br.people.temporary-interval
export function validateChain(rules: MovementRulesContent, predecessor: ChainLink, successor: ChainLink): Omit<ChainVerdict, 'used'> {
  const findings: ReviewFinding[] = [];
  let blocked = false;
  const end = predecessor.end;
  if (end === null) return { verdict: 'ok', findings };
  if (isTemporary(predecessor) && isTemporary(successor) && LocalDate.compare(successor.start, LocalDate.addDays(end, rules.temporaryReturnDays)) <= 0) {
    const client = predecessor.externalPartyId ?? null;
    if (client === null || (successor.externalPartyId ?? null) === null) findings.push(finding('temporary_client_unknown', undefined, { days: rules.temporaryReturnDays }));
    else if (client === successor.externalPartyId) {
      findings.push(finding('temporary_return', undefined, { days: rules.temporaryReturnDays }));
      blocked = true;
    }
  }
  const sameEmployer = predecessor.legalEntityId === successor.legalEntityId;
  if (sameEmployer && isCltFixedTerm(rules, predecessor) && isCltFixedTerm(rules, successor) && LocalDate.compare(successor.start, LocalDate.addMonths(end, rules.successionMonths)) <= 0) {
    findings.push(finding('fixed_term_succession', undefined, { months: rules.successionMonths }));
  }
  if (sameEmployer && predecessor.kind === 'employee' && successor.kind === 'external_worker' && LocalDate.compare(successor.start, LocalDate.addMonths(end, rules.outsourcingQuarantineMonths)) <= 0) {
    findings.push(finding('outsourcing_quarantine', undefined, { months: rules.outsourcingQuarantineMonths }));
  }
  if (blocked) return { verdict: 'block', findings };
  return { verdict: findings.length > 0 ? 'warn' : 'ok', findings };
}

/**
 * Whether an employee's Registration Number may no longer be corrected: the admission (S-2200, or
 * S-2190) carrying it is due by the day before the start, so from the start it is presumed
 * transmitted, and a correction needs the event excluded and sent again.
 */
// needs-validation: br.people.number-correction
export function vetoNumberCorrection(relationship: { readonly kind: string; readonly start: LocalDate }, date: LocalDate): { readonly veto: boolean; readonly labelKey: string | null } {
  if (relationship.kind !== 'employee' || LocalDate.compare(date, relationship.start) < 0) return { veto: false, labelKey: null };
  return { veto: true, labelKey: `${KEY}.findings.number_transmitted` };
}
