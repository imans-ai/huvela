/**
 * Movement Authorities (ADR 0175, ADR 0082). Pure.
 *
 * A Movement decided elsewhere is created `authorized` from a Movement Authority: a resolved,
 * immutable revision of another record (the Movement's own Approval Case, a Decision Package, a
 * Promotion Nomination) that covers exactly one payload. What it covers is a hash over the
 * canonical form of what was approved:
 *
 * - for every type but a termination: the relationship, the type, the effective date, the reason
 *   and the values of every fact group it changes (the Job and placement in `assignment`, the pay
 *   in `base_pay`, the Pay Placement), absolute and never deltas;
 * - for a termination: the relationship, the reason and the approved invariants, modality and
 *   notice regime. Its dates are derived by the pack from the day of the Communication, so they are
 *   not covered, and the status it writes (`ended`) follows from the type.
 *
 * Never covered: the order of keys, the ids of the rows the Movement was based on (the stale check
 * at release is theirs), the pack's review (run again at release), who asked and when.
 */
import type { Id } from '../../../../../kernel/ids';
import type { LocalDate } from '../../../../../kernel/time';
import { type MovementType, TERMINATION_MODALITIES, type TerminationModality } from '../../../relationships/core/domain/movement-types';

/** How notice is given. */
export const NOTICE_REGIMES = ['worked', 'in_lieu', 'waived', 'none'] as const;
export type NoticeRegime = (typeof NOTICE_REGIMES)[number];

/**
 * Where a Movement Authority stands. `requested`: a Movement submitted to be authorised by its own
 * Approval Case, not decided yet; `authorized`: unused, may be withdrawn or expire; `releasing`:
 * released, waiting for an Acceptance the pack requires; `applied`: used; `stale`: what the
 * Movement was based on changed before it was released; `withdrawn` and `expired`: never used.
 */
export const AUTHORITY_STATES = ['requested', 'authorized', 'releasing', 'applied', 'withdrawn', 'expired', 'stale'] as const;
export type AuthorityState = (typeof AUTHORITY_STATES)[number];

/** Every type but a hire (drafted with its relationship and confirmed by its own case) may be authorised. */
export const AUTHORIZABLE_TYPES = ['job_change', 'transfer', 'pay_change', 'reporting_change', 'contract_change', 'termination', 'reinstatement'] as const satisfies readonly MovementType[];

/** The approved invariants of a termination (ADR 0082): what a new authority is needed to change. */
export interface TerminationInvariants {
  /** The Offboarding Case's Modality, the one the Movement's termination facts hold. */
  readonly modality: TerminationModality;
  readonly noticeRegime: NoticeRegime;
}

/** What a Movement Authority authorises: one Movement about one relationship. */
export interface AuthorizedPayload {
  readonly relationshipId: Id;
  readonly type: MovementType;
  /**
   * The first day of the new values. For a termination, the day after the last day as planned:
   * the pack derives the real one at the Communication and the authority does not cover it.
   */
  readonly effectiveDate: LocalDate;
  /** A code of the `people.movement_reason` Catalog; required for a termination. */
  readonly reasonCode?: string | null;
  /** The absolute values of the fact groups it changes, by group code. */
  readonly changes: Readonly<Record<string, unknown>>;
  /** A termination's approved invariants; required for a termination, refused for any other type. */
  readonly termination?: TerminationInvariants | null;
}

/** Whether the authority covers the effective date (every type but a termination). */
export const coversEffectiveDate = (type: MovementType): boolean => type !== 'termination';

/** Why a payload cannot be authorised at all, or `null`. */
export function payloadIssue(payload: AuthorizedPayload): string | null {
  if (!(AUTHORIZABLE_TYPES as readonly string[]).includes(payload.type)) return 'type_not_authorizable';
  if (payload.type !== 'termination') return payload.termination ? 'invariants_only_for_termination' : null;
  if (!payload.reasonCode?.trim()) return 'reason_required';
  const invariants = payload.termination;
  if (!invariants) return 'termination_invariants_required';
  if (!(TERMINATION_MODALITIES as readonly string[]).includes(invariants.modality)) return 'unknown_modality';
  if (!(NOTICE_REGIMES as readonly string[]).includes(invariants.noticeRegime)) return 'unknown_notice_regime';
  return null;
}

/** What the authority covers, as a JSON value; see the file's head. */
export function coveredPayload(payload: AuthorizedPayload): Readonly<Record<string, unknown>> {
  const reasonCode = payload.reasonCode?.trim() || null;
  if (payload.type === 'termination') {
    return {
      relationshipId: payload.relationshipId,
      type: payload.type,
      reasonCode,
      modality: payload.termination?.modality ?? null,
      noticeRegime: payload.termination?.noticeRegime ?? null,
    };
  }
  return {
    relationshipId: payload.relationshipId,
    type: payload.type,
    effectiveDate: payload.effectiveDate,
    reasonCode,
    changes: payload.changes,
  };
}

/** JSON with object keys sorted, no whitespace and `undefined` members left out, so that the same content always reads the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`A covered payload holds finite numbers only, not ${value}`);
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Readonly<Record<string, unknown>>;
    const entries = Object.keys(record).filter(key => record[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  throw new TypeError(`A covered payload holds JSON values only, not ${typeof value}`);
}

/** The text the payload hash is taken over: the canonical form of what the authority covers. */
export const canonicalPayload = (payload: AuthorizedPayload): string => canonicalJson(coveredPayload(payload));

/** What a kind's verifier found about the record holding an authority. */
export interface AuthorityFinding {
  /** Whether the record is resolved (approved) at an immutable revision. */
  readonly resolved: boolean;
  /** The revision decided; a later revision of the record is another authority. */
  readonly revision: string;
  /** The relationship the record decided about. */
  readonly relationshipId: Id;
  /** The Movement types the record may authorise. */
  readonly types: readonly MovementType[];
  /** The hash of the payload the record approved (`authorityPayloadHash`). */
  readonly payloadHash: string;
}

/**
 * Why an authority does not authorise this payload, or `null` when it does: the record must exist
 * in the Organization (`finding` not `null`), decide about the same relationship, list the type,
 * be resolved, not have been used, and cover exactly this payload.
 */
export function authorityRefusal(input: {
  readonly finding: AuthorityFinding | null;
  readonly payload: AuthorizedPayload;
  readonly payloadHash: string;
  readonly used: boolean;
}): string | null {
  const { finding, payload } = input;
  if (finding === null) return 'authority_not_found';
  if (finding.relationshipId !== payload.relationshipId) return 'authority_other_subject';
  if (!finding.types.includes(payload.type)) return 'authority_type_not_covered';
  if (!finding.resolved) return 'authority_not_resolved';
  if (input.used) return 'authority_used';
  if (finding.payloadHash !== input.payloadHash) return 'authority_payload_differs';
  return null;
}

/**
 * Why an authorised Movement cannot be released, or `null`: only an unused (`authorized`) or
 * releasing authority is released; an applied one is released again without effect (idempotent).
 */
export function releaseRefusal(state: AuthorityState): string | null {
  if (state === 'authorized' || state === 'releasing' || state === 'applied') return null;
  return `authority_${state}`;
}

/** The states in which an authorised Movement can still be withdrawn: before it is applied. */
export const WITHDRAWABLE_AUTHORITY_STATES = ['authorized', 'releasing'] as const satisfies readonly AuthorityState[];
