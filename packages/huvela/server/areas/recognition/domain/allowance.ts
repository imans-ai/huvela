/**
 * The limits on giving Recognitions. Pure.
 *
 * An author has an allowance per calendar month (10 as shipped, an Organization setting from 1 to
 * 50), private Recognitions included, and gives at most two to the same person in a month. Every
 * Recognition given counts, even one withdrawn or hidden later: withdrawing gives nothing back.
 * Manager to report and report to manager are allowed.
 */
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { SAME_PERSON_CAP } from './model';

/** The calendar month (UTC: one month for the whole Organization) an instant falls in, as its first and last instants. */
export function monthOf(at: Instant): { readonly from: Instant; readonly until: Instant } {
  const day = Instant.inZone(at, TimeZone.utc).date;
  const first = LocalDate.startOfMonth(day);
  return { from: Instant.startOfDay(first, TimeZone.utc), until: Instant.startOfDay(LocalDate.addMonths(first, 1), TimeZone.utc) };
}

/** Why a new Recognition is over the limits, or `null`. */
export type AllowanceProblem
  = | { readonly rule: 'allowance_reached'; readonly allowance: number }
    | { readonly rule: 'same_person_cap'; readonly personId: Id };

export interface AllowanceInput {
  /** The recipients of each Recognition the author gave this month. */
  readonly givenThisMonth: readonly (readonly Id[])[];
  readonly allowance: number;
  /** The recipients of the new one. */
  readonly recipients: readonly Id[];
}

export function allowanceProblem(input: AllowanceInput): AllowanceProblem | null {
  if (input.givenThisMonth.length >= input.allowance) return { rule: 'allowance_reached', allowance: input.allowance };
  for (const personId of input.recipients) {
    const given = input.givenThisMonth.filter(recipients => recipients.includes(personId)).length;
    if (given >= SAME_PERSON_CAP) return { rule: 'same_person_cap', personId };
  }
  return null;
}
