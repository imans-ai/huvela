/**
 * The rules of a consent record (ADR 0072; LGPD art. 8): consent is recorded only for optional
 * processing. Processing the Processing Registry declares on another legal basis (a legal
 * obligation, the contract) never rests on consent, because an employee's consent is hardly free
 * and refusing must cost nothing; recording one there would pretend otherwise.
 *
 * A consent is proved by an Acceptance the Person gave or, when the Person cannot sign in (a
 * candidate), by an evidence Document a member of staff records with the text the Person agreed to;
 * a ticked box without evidence is refused. It is `given` until withdrawn or until it expires.
 */
import type { LocalDate } from '../../../kernel/time';

/**
 * How a consent was given. `guest_link` and `public_form` need the Host's Guest sessions and public
 * routes and are not accepted yet; the column already allows them.
 */
export const CONSENT_MEANS = ['acceptance', 'recorded_by_staff', 'guest_link', 'public_form'] as const;
export type ConsentMeans = (typeof CONSENT_MEANS)[number];

/** The means `recordConsent` accepts today. */
export const ACCEPTED_MEANS: readonly ConsentMeans[] = ['acceptance', 'recorded_by_staff'];

/** Who gave it: the Person, or their guardian (a minor's). */
export const CONSENT_GIVERS = ['subject', 'guardian'] as const;
export type ConsentGiverKind = (typeof CONSENT_GIVERS)[number];

export type ConsentState = 'given' | 'withdrawn' | 'expired';

/**
 * Whether consent may be recorded for a purpose: `basis` is the legal basis the Processing Registry
 * declares for an activity of the same code, or `null` when no activity has it (an optional purpose
 * of the Organization's own list or of an area).
 */
export function consentMayCover(basis: string | null): boolean {
  return basis === null || basis === 'consent';
}

/**
 * Where a consent stands on `today`: withdrawn once withdrawn (never undone), expired from its
 * expiry day on (whether or not the expiry work has run yet), given otherwise. A new consent is a
 * new record.
 */
export function consentState(consent: { readonly withdrawnAt: string | null; readonly expiredAt?: string | null; readonly expiresOn?: LocalDate | null }, today: LocalDate): ConsentState {
  if (consent.withdrawnAt !== null) return 'withdrawn';
  if ((consent.expiredAt ?? null) !== null) return 'expired';
  const expiresOn = consent.expiresOn ?? null;
  if (expiresOn !== null && expiresOn <= today) return 'expired';
  return 'given';
}

/** What a consent to record carries, as far as the rules below look at it. */
export interface ConsentProofShape {
  readonly means: ConsentMeans;
  readonly hasAcceptance: boolean;
  readonly hasEvidence: boolean;
  readonly hasTextVersion: boolean;
  readonly givenBy: ConsentGiverKind;
  readonly guardianNamed: boolean;
  readonly expiresOn: LocalDate | null;
}

/** The field a refusal names and its rule. */
export interface ConsentProblem {
  readonly rule: 'means_not_available' | 'acceptance_required' | 'evidence_required' | 'text_version_required' | 'acceptance_given_by_subject' | 'guardian_required' | 'expiry_not_in_future';
  readonly field: string;
  readonly code: 'invalid_input' | 'domain_rule_violated';
}

/** Why a consent cannot be recorded as given, or `null` when its proof is complete. */
export function consentProofProblem(input: ConsentProofShape, today: LocalDate): ConsentProblem | null {
  if (!ACCEPTED_MEANS.includes(input.means)) return { rule: 'means_not_available', field: 'means', code: 'domain_rule_violated' };
  if (input.means === 'acceptance') {
    if (!input.hasAcceptance) return { rule: 'acceptance_required', field: 'acceptanceId', code: 'invalid_input' };
    if (input.givenBy !== 'subject') return { rule: 'acceptance_given_by_subject', field: 'givenBy', code: 'domain_rule_violated' };
  }
  else {
    if (!input.hasEvidence) return { rule: 'evidence_required', field: 'evidenceDocumentId', code: 'invalid_input' };
    if (!input.hasTextVersion) return { rule: 'text_version_required', field: 'textVersion', code: 'invalid_input' };
  }
  if (input.givenBy === 'guardian' && !input.guardianNamed) return { rule: 'guardian_required', field: 'givenBy', code: 'invalid_input' };
  if (input.expiresOn !== null && input.expiresOn <= today) return { rule: 'expiry_not_in_future', field: 'expiresOn', code: 'invalid_input' };
  return null;
}

const MODULE = /^[a-z][a-z0-9-]*$/;
const PURPOSE = /^([a-z][a-z0-9-]*)\.[a-z][a-z0-9_]*$/;
const CAPABILITY = /^huvela\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

/**
 * Why an area's purpose registration is malformed: the code is `<module folder>.<snake_case>` under
 * the owner's own folder, and the capability a Host Permission `huvela.<resource>.<action>`.
 */
export function purposeRegistrationProblem(input: { readonly code: string; readonly owner: string; readonly capability: string }): string | null {
  if (!MODULE.test(input.owner)) return `consent purpose owner "${input.owner}" is not a module folder`;
  const match = PURPOSE.exec(input.code);
  if (!match) return `consent purpose "${input.code}" is not <module folder>.<snake_case>`;
  if (match[1] !== input.owner) return `consent purpose "${input.code}" is not under its owner "${input.owner}"`;
  if (!CAPABILITY.test(input.capability)) return `consent purpose "${input.code}": capability "${input.capability}" is not huvela.<resource>.<action>`;
  return null;
}

/** A contact as locators compare it: an e-mail trimmed and lower-cased, a phone as its digits. */
export function normalizedContact(input: { readonly email?: string | null; readonly phone?: string | null }): { email: string | null; phone: string | null } {
  const email = input.email?.trim().toLowerCase() || null;
  const digits = input.phone?.replace(/\D/g, '') ?? '';
  return { email, phone: digits.length >= 8 ? digits : null };
}
