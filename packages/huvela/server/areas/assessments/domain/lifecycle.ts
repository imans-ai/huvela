/**
 * The dated rules of Applications, results and Result Shares, as pure functions over local dates:
 *
 * - An offer expires silently 30 days after it was made; the Person's list shows it as expired.
 * - A result is valid for its instrument's months (24 by default) from the day it was completed;
 *   past that it is labelled as old and its shares end. The re-take interval (6 months by default)
 *   counts from the last completed Application, a deleted one included.
 * - A Result Share lasts 90 days by default and 365 at most, never beyond the result's validity.
 * - A campaign shows its owner the invited count and completion only as a bucket, and only for ten
 *   or more invited; below that, nothing.
 * - A share names one Person, or the sharer's manager. Never a hiring team, a recruiter acting on a
 *   Candidacy or a Candidacy.
 */
import { LocalDate } from '../../../kernel/time';

export const OFFER_DAYS = 30;
export const REMINDER_DAYS = 7;
export const DEFAULT_VALIDITY_MONTHS = 24;
export const DEFAULT_RETAKE_MONTHS = 6;
export const DEFAULT_SHARE_DAYS = 90;
export const MAX_SHARE_DAYS = 365;
/** Campaign totals are shown only from this many invited. */
export const CAMPAIGN_TOTALS_MINIMUM = 10;
/** The youngest a Person taking an assessment may be (pending specialist review). */
export const MINIMUM_AGE = 18;

/** The day an offer made on `offeredOn` expires (it is no longer open on that day). */
export const offerExpiresOn = (offeredOn: LocalDate): LocalDate => LocalDate.addDays(offeredOn, OFFER_DAYS);

/** Whether an offer still waiting for an answer is past its day. */
export const offerExpired = (expiresOn: LocalDate | null, today: LocalDate): boolean => expiresOn !== null && expiresOn <= today;

/** The last day a result completed on `completedOn` is valid. */
export const validUntil = (completedOn: LocalDate, months: number): LocalDate => LocalDate.addDays(LocalDate.addMonths(completedOn, months), -1);

/** Whether a result is past its validity (shown as old, its shares ended). */
export const isOld = (until: LocalDate, today: LocalDate): boolean => until < today;

/** The first day a new Application of the same instrument may start, after one completed on `lastCompletedOn`. */
export const retakeOpensOn = (lastCompletedOn: LocalDate, months: number): LocalDate => LocalDate.addMonths(lastCompletedOn, months);

export type ShareWindow
  = | { readonly startsOn: LocalDate; readonly expiresOn: LocalDate }
    | { readonly refused: 'share_days' | 'result_old' };

/**
 * When a share given today ends: after `days` (90 by default, 1 to 365), and never after the
 * result's last valid day. `expiresOn` is the first day it no longer opens the result.
 */
export function shareWindow(input: { readonly today: LocalDate; readonly days?: number | null; readonly validUntil: LocalDate }): ShareWindow {
  const days = input.days ?? DEFAULT_SHARE_DAYS;
  if (!Number.isInteger(days) || days < 1 || days > MAX_SHARE_DAYS) return { refused: 'share_days' };
  if (isOld(input.validUntil, input.today)) return { refused: 'result_old' };
  const asked = LocalDate.addDays(input.today, days);
  const validityEnd = LocalDate.addDays(input.validUntil, 1);
  return { startsOn: input.today, expiresOn: asked < validityEnd ? asked : validityEnd };
}

export type ShareState = 'active' | 'expired' | 'revoked' | 'result_deleted' | 'manager_changed';

/** Where a share stands today. */
export function shareState(share: { readonly expiresOn: LocalDate; readonly endReason: Exclude<ShareState, 'active' | 'expired'> | null }, today: LocalDate): ShareState {
  if (share.endReason !== null) return share.endReason;
  return share.expiresOn <= today ? 'expired' : 'active';
}

export const COMPLETION_BUCKETS = ['under_25', '25_to_50', '50_to_75', '75_or_more'] as const;
export type CompletionBucket = (typeof COMPLETION_BUCKETS)[number];

export type CampaignTotals
  = | { readonly shown: true; readonly invited: number; readonly completion: CompletionBucket }
    | { readonly shown: false; readonly minimum: number };

/** What a campaign's owner sees: nothing per person, and nothing at all under ten invited. */
export function campaignTotals(invited: number, completed: number): CampaignTotals {
  if (invited < CAMPAIGN_TOTALS_MINIMUM) return { shown: false, minimum: CAMPAIGN_TOTALS_MINIMUM };
  const share = completed / invited;
  let completion: CompletionBucket = '75_or_more';
  if (share < 0.25) completion = 'under_25';
  else if (share < 0.5) completion = '25_to_50';
  else if (share < 0.75) completion = '50_to_75';
  return { shown: true, invited, completion };
}

/** The recipients a share may name: one Person, or the sharer's manager today. */
export const RECIPIENT_KINDS = ['person', 'manager'] as const;
export type RecipientKind = (typeof RECIPIENT_KINDS)[number];

/** Whether a recipient kind may receive a share; a hiring team, a recruiter on a Candidacy or a Candidacy never may. */
export const recipientAllowed = (kind: string): kind is RecipientKind => (RECIPIENT_KINDS as readonly string[]).includes(kind);
