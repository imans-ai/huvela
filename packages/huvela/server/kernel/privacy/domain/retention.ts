/**
 * Retention arithmetic (ADR 0011): when a record whose purpose ended may be disposed of, and which
 * period an Organization may choose. Pure.
 *
 * There is no single retention clock: every record counts from its own anchor (the day its purpose
 * ended) by the rule of its processing activity. The Country Pack gives the legal minimum; the
 * Organization may set any period at or above it. The pack may also propose a default period
 * (`defaultMonths`, a policy and not law: ADR 0072), used while the Organization has chosen none.
 * A rule the pack does not list means "retain": no due date, so nothing is ever proposed for
 * disposal until a reviewed entry exists.
 */
import { LocalDate } from '../../time';

/** The legal minimum of one retention rule, as the Country Pack's dataset gives it. */
export interface RetentionMinimum {
  /** Months counted from the anchor; 0 when the law sets none but the pack lists the rule. */
  readonly months: number;
  /** The entry still awaits validation by a specialist: shown with every proposal that relies on it. */
  readonly awaitingValidation: boolean;
  /** The pack's default period in months, used when the Organization chose none; absent or `null`: none. */
  readonly defaultMonths?: number | null;
}

export interface RetentionInput {
  /** The day the record's purpose ended. */
  readonly anchor: LocalDate;
  /** The pack's legal minimum; `null` when the pack lists no entry for the rule. */
  readonly minimum: RetentionMinimum | null;
  /** The period the Organization chose for the activity, in months; `null` when it chose none. */
  readonly organizationMonths: number | null;
}

/**
 * The period a record is kept, in months from its anchor, or `null` when it is retained without end
 * (the pack lists no minimum for its rule): `max(minimum, organization ?? default ?? 0)`. The
 * Organization's period replaces the pack's default; neither, however it was stored, shortens the
 * legal minimum.
 */
export function retentionMonths(minimum: RetentionMinimum | null, organizationMonths: number | null): number | null {
  if (minimum === null) return null;
  return Math.max(minimum.months, organizationMonths ?? minimum.defaultMonths ?? 0);
}

/** The first day a record may be disposed of, or `null` when it is retained without end. */
export function retentionDue(input: RetentionInput): LocalDate | null {
  const months = retentionMonths(input.minimum, input.organizationMonths);
  return months === null ? null : LocalDate.addMonths(input.anchor, months);
}

/**
 * Whether the periods of a rule still wait for the Organization to confirm them (ADR 0072): the pack
 * proposes a default, and no confirmation was recorded for the period now in force (a confirmation
 * of another period, before a dataset upgrade or a new Organization period, no longer counts).
 * Until then every disposal proposal that relies on the rule carries the validation flag.
 */
export function awaitsConfirmation(minimum: RetentionMinimum | null, organizationMonths: number | null, confirmedMonths: number | null | undefined): boolean {
  if (minimum === null || minimum.defaultMonths === undefined || minimum.defaultMonths === null) return false;
  return confirmedMonths !== retentionMonths(minimum, organizationMonths);
}

export type PeriodCheck
  = | { readonly ok: true }
    | { readonly ok: false; readonly problem: 'not_whole_months' | 'below_minimum'; readonly minimumMonths?: number };

/**
 * Whether an Organization may set `months` as an activity's retention period: whole months, never
 * below the legal minimum. Without a legal minimum (the pack lists no entry) any period may be
 * stored; records are still retained until a minimum exists.
 */
export function checkOrganizationPeriod(months: number, minimum: RetentionMinimum | null): PeriodCheck {
  if (!Number.isSafeInteger(months) || months < 0) return { ok: false, problem: 'not_whole_months' };
  if (minimum !== null && months < minimum.months) return { ok: false, problem: 'below_minimum', minimumMonths: minimum.months };
  return { ok: true };
}

/** Whether a record is due for disposal on `today`. */
export const isDue = (due: LocalDate | null, today: LocalDate): boolean => due !== null && due <= today;
