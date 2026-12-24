/**
 * Grant constraints (ADR 0152), as pure functions.
 *
 * A non-clinical person may hold `health_clinical` only as a **Designated Reviewer**: a named Grant
 * that ends within twelve months, over a population that never includes the holder or the holder's
 * reporting line, which gives nothing until the holder accepted a confidentiality Policy Document.
 * The three are constraints a Grant carries, declared by its Access Profile (every Grant of the
 * profile takes them) or by the grant command (one Grant takes them):
 *
 * - `maxDuration: { months }`: the Grant needs an end, at most that many calendar months after its
 *   first day, and never more than twelve. Its expiry is warned `EXPIRY_WARNING_DAYS` before.
 * - `excludeOwnLine`: the population leaves out the holder's Person and every relationship that
 *   reports to the holder, as of today.
 * - `requiresAcceptance: { policy }`: the Grant gives nothing while the holder's Person has not
 *   accepted the version in force of that Policy Document. A profile may leave `policy` null: each
 *   Grant of it then names the policy.
 *
 * `DESIGNATED_REVIEWER` is the three together, for a reference profile such as the medical
 * certificate reviewer of time off.
 */
import type { Id } from '../../ids';
import { LocalDate } from '../../time';

/** The longest a constrained Grant may run (ADR 0152: "a named Grant that ends within twelve months"). */
export const MAX_DURATION_MONTHS = 12;

/** How many days before its end a Grant with a maximum duration is warned. */
export const EXPIRY_WARNING_DAYS = 30;

export interface MaxDuration {
  readonly months: number;
}

/** What one Grant carries, after its profile's constraints and the command's are put together. */
export interface GrantConstraints {
  readonly maxDuration?: MaxDuration;
  readonly excludeOwnLine?: boolean;
  readonly requiresAcceptance?: { readonly policy: Id };
}

/** What an Access Profile declares for every Grant of it; a null `policy` is named by each Grant. */
export interface ProfileConstraints {
  readonly maxDuration?: MaxDuration;
  readonly excludeOwnLine?: boolean;
  readonly requiresAcceptance?: { readonly policy: Id | null };
}

/** The Designated Reviewer of ADR 0152: twelve months at most, never one's own line, after the Acceptance. */
export const DESIGNATED_REVIEWER: ProfileConstraints = Object.freeze({
  maxDuration: Object.freeze({ months: MAX_DURATION_MONTHS }),
  excludeOwnLine: true,
  requiresAcceptance: Object.freeze({ policy: null }),
});

/** Why constraints or a constrained Grant are refused; each is an error code of the module. */
export type ConstraintRefusal
  = | 'max_duration_months'
    | 'acceptance_policy_required'
    | 'acceptance_policy_conflict'
    | 'max_duration_until_required'
    | 'grant_too_long';

/** Why declared constraints are refused, or null: the months are a whole number from 1 to 12. */
export function constraintsProblem(constraints: ProfileConstraints | null | undefined): ConstraintRefusal | null {
  const months = constraints?.maxDuration?.months;
  if (months === undefined) return null;
  return Number.isSafeInteger(months) && months >= 1 && months <= MAX_DURATION_MONTHS ? null : 'max_duration_months';
}

/** The constraints with the ones that ask nothing left out; null when none is left. */
export function normalisedConstraints<C extends ProfileConstraints>(constraints: C | null | undefined): C | null {
  if (!constraints) return null;
  const out: { maxDuration?: MaxDuration; excludeOwnLine?: boolean; requiresAcceptance?: { policy: Id | null } } = {};
  if (constraints.maxDuration) out.maxDuration = { months: constraints.maxDuration.months };
  if (constraints.excludeOwnLine) out.excludeOwnLine = true;
  if (constraints.requiresAcceptance) out.requiresAcceptance = { policy: constraints.requiresAcceptance.policy };
  return Object.keys(out).length === 0 ? null : (out as unknown as C);
}

/** Whether two sets of declared constraints ask the same. */
export function sameConstraints(a: ProfileConstraints | null | undefined, b: ProfileConstraints | null | undefined): boolean {
  return JSON.stringify(normalisedConstraints(a)) === JSON.stringify(normalisedConstraints(b));
}

/**
 * The constraints one Grant carries: the stricter of the profile's and the command's for the
 * duration, the exclusion when either asks it, and the one policy either names. A profile asking an
 * Acceptance whose policy neither names, or two different policies, is refused.
 */
export function effectiveConstraints(profile: ProfileConstraints | null | undefined, grant: GrantConstraints | null | undefined): { constraints: GrantConstraints | null } | { refused: ConstraintRefusal } {
  const problem = constraintsProblem(profile) ?? constraintsProblem(grant);
  if (problem) return { refused: problem };
  const months = [profile?.maxDuration?.months, grant?.maxDuration?.months].filter((value): value is number => value !== undefined);
  const named = profile?.requiresAcceptance?.policy ?? null;
  const given = grant?.requiresAcceptance?.policy ?? null;
  if (named !== null && given !== null && named !== given) return { refused: 'acceptance_policy_conflict' };
  const policy = named ?? given;
  if (profile?.requiresAcceptance && policy === null) return { refused: 'acceptance_policy_required' };
  return {
    constraints: normalisedConstraints<GrantConstraints>({
      ...(months.length > 0 ? { maxDuration: { months: Math.min(...months) } } : {}),
      ...(profile?.excludeOwnLine || grant?.excludeOwnLine ? { excludeOwnLine: true } : {}),
      ...(policy !== null ? { requiresAcceptance: { policy } } : {}),
    }),
  };
}

/**
 * Whether a Grant's days fit its maximum duration: it needs a last day, and that day comes before
 * the same date `months` later (twelve months from 2026-01-15 allow up to 2027-01-14).
 */
export function durationProblem(constraints: GrantConstraints | null, period: { readonly from: LocalDate; readonly until: LocalDate | null }): ConstraintRefusal | null {
  const months = constraints?.maxDuration?.months;
  if (months === undefined) return null;
  if (period.until === null) return 'max_duration_until_required';
  return period.until < LocalDate.addMonths(period.from, months) ? null : 'grant_too_long';
}

/** The day the expiry of a Grant with a maximum duration is warned: `EXPIRY_WARNING_DAYS` before it ends, never before it starts. */
export function expiryWarningOn(constraints: GrantConstraints | null, period: { readonly from: LocalDate; readonly until: LocalDate | null }): LocalDate | null {
  if (!constraints?.maxDuration || period.until === null) return null;
  return LocalDate.max(period.from, LocalDate.addDays(period.until, 1 - EXPIRY_WARNING_DAYS));
}
