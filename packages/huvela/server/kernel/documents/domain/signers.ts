/**
 * The rules of Required Signers: who must sign one Document Version, and where
 * each of them stands. Pure: the entry point loads the rows and asks here.
 *
 * - A signer is a Person, asked through an Acceptance Request of the version (they sign in the app,
 *   through a Signature Provider, or on paper recorded on their behalf), or an external party with
 *   no Person (a school, a training entity), who signs only on paper.
 * - A signer is `pending` until `signed`, `refused` or `unable` (both recorded on their behalf), or
 *   until the version is no longer the one in force (`superseded`) or the request was withdrawn.
 * - The means is how the signature was given: `in_app` (the Person's own session), `provider`,
 *   `on_behalf` (a hand-signed copy, scanned, with the recorder named), or `kiosk` (an
 *   acknowledgement with the Worker PIN at an enrolled kiosk).
 * - A version's signatures are complete when every signer signed.
 */
import type { AcceptanceRequestState, AuthenticationMethod, OnBehalfOutcome } from './acceptance';

export const SIGNER_STATES = ['pending', 'signed', 'refused', 'unable', 'superseded', 'withdrawn'] as const;
export type SignerState = (typeof SIGNER_STATES)[number];

export const SIGNATURE_MEANS = ['in_app', 'provider', 'on_behalf', 'kiosk'] as const;
export type SignatureMeans = (typeof SIGNATURE_MEANS)[number];

const MEANS: Readonly<Record<AuthenticationMethod, SignatureMeans>> = {
  host_session: 'in_app',
  signature_provider: 'provider',
  recorded_on_behalf: 'on_behalf',
  kiosk_pin: 'kiosk',
};

/** The means of an Acceptance, from how it was given. */
export const meansOf = (method: AuthenticationMethod): SignatureMeans => MEANS[method];

/** What is known about one signer. */
export interface SignerFacts {
  /** The state of the signer's Acceptance Request; `null` for an external signer. */
  readonly requestState: AcceptanceRequestState | null;
  /** How the Acceptance was given, when there is one. */
  readonly acceptedBy: AuthenticationMethod | null;
  /** What a record on the signer's behalf says, when there is one. */
  readonly onBehalf: OnBehalfOutcome | null;
  /** Whether the version to sign is still the one in force. */
  readonly versionInForce: boolean;
}

/** Where a signer stands, and by which means when they answered. */
export function signerState(facts: SignerFacts): { readonly state: SignerState; readonly means: SignatureMeans | null } {
  if (facts.acceptedBy !== null) return { state: 'signed', means: meansOf(facts.acceptedBy) };
  if (facts.onBehalf !== null) return { state: facts.onBehalf, means: 'on_behalf' };
  if (facts.requestState === 'withdrawn') return { state: 'withdrawn', means: null };
  if (facts.requestState === 'superseded' || !facts.versionInForce) return { state: 'superseded', means: null };
  return { state: 'pending', means: null };
}

/** Whether a version's signatures are complete: it has signers and every one signed. */
export function signaturesComplete(states: readonly SignerState[]): boolean {
  return states.length > 0 && states.every(state => state === 'signed');
}

/** A signer's role: a snake_case code the requiring module names (`worker`, `technical_responsible`, `school`). */
export const isSignerRole = (role: string): boolean => /^[a-z][a-z0-9_]{0,59}$/.test(role);
