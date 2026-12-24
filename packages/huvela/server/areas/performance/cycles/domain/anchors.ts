/**
 * Anchored dates of Review Programmes: the dates the core anchors give, the stage dates a review
 * carries, the anchor month it joins, and what a change of anchor dates does to the reviews already
 * enrolled. Pure.
 *
 * - `admission`: the admission date plus some calendar months and days (a day the target month lacks
 *   becomes its last day: 31 August plus six months is 28 or 29 February).
 * - `anniversary`: every year of the admission date; 29 February is 28 February in a common year.
 * - `trial_term_end`: the end of each trial term of the contract terms (the first, then the one an
 *   extension gives).
 * - A review's stage dates are the anchor date plus the programme's offsets; it joins the cycle of
 *   the anchor date's month.
 * - `reconcile` compares the occurrences enrolled with those known now: an occurrence not enrolled
 *   is enrolled while its last stage date has not passed; a moved date re-dates a review still
 *   `pending` and flags one that started (`anchor_moved`). An extension (a trial term that extends
 *   the one before) moves the earlier term's review while it is `pending`, so one review is held
 *   for the trial's new end; a started one is flagged and the extension is enrolled on its own.
 *   With an anchor that follows moves, a pending review whose occurrence vanished before its date
 *   follows the next one; an occurrence whose date went by is not a move.
 */
import { LocalDate } from '../../../../kernel/time';
import type { StageOffsets } from '../../templates/domain/programme';
import type { StoredSchedule } from '../schema';

/** One occurrence of an anchor for a relationship: a key unique per relationship and its date. */
export interface AnchorOccurrence {
  readonly key: string;
  readonly date: LocalDate;
  /** The occurrence this one extends (a trial term after an extension extends the one before). */
  readonly extends?: string;
}

/** The date of the `admission` anchor: the admission date plus months, then days. */
export function admissionAnchorDate(start: LocalDate, after: { readonly months: number; readonly days: number }): LocalDate {
  return LocalDate.addDays(LocalDate.addMonths(start, after.months), after.days);
}

/** The anniversaries of the admission date around a day: the last one on or before it and the next one. */
export function anniversariesAround(start: LocalDate, today: LocalDate): AnchorOccurrence[] {
  const out: AnchorOccurrence[] = [];
  const years = Math.max(1, LocalDate.parts(today).year - LocalDate.parts(start).year - 1);
  for (let year = years; year <= years + 2; year += 1) {
    const date = LocalDate.addYears(start, year);
    out.push({ key: `anniversary-${year}`, date });
  }
  const next = out.findIndex(entry => entry.date > today);
  if (next < 0) return out.slice(-1);
  return next === 0 ? out.slice(0, 1) : out.slice(next - 1, next + 1);
}

/** The occurrence of a trial term: keyed by its sequence (1, then 2 after an extension, which extends 1). */
export const trialOccurrence = (term: { readonly end: LocalDate; readonly sequence: number }): AnchorOccurrence => ({
  key: `trial-${term.sequence}`,
  date: term.end,
  ...(term.sequence > 1 ? { extends: `trial-${term.sequence - 1}` } : {}),
});

/** The stage dates of a review anchored on a date. */
export function stageDates(anchorDate: LocalDate, offsets: StageOffsets): { readonly opensOn: LocalDate; readonly schedule: StoredSchedule } {
  const at = (days: number) => LocalDate.addDays(anchorDate, days);
  return {
    opensOn: at(offsets.opens),
    schedule: {
      answeringDue: at(offsets.answeringDue),
      answeringCutoff: at(offsets.answeringCutoff),
      conclusionDue: at(offsets.conclusionDue),
      releaseFrom: at(offsets.releaseFrom),
      releaseUntil: at(offsets.releaseUntil),
    },
  };
}

/** The month a review anchored on a date joins, as `YYYY-MM`. */
export const anchorMonth = (date: LocalDate): string => date.slice(0, 7);

/** The first and last day of an anchor month. */
export function monthBounds(month: string): { readonly from: LocalDate; readonly to: LocalDate } {
  const from = LocalDate.parse(`${month}-01`);
  return { from, to: LocalDate.endOfMonth(from) };
}

/** Whether an occurrence's last stage date (the end of the release window) is on or after a day. */
export const stillOpen = (occurrence: AnchorOccurrence, offsets: StageOffsets, today: LocalDate): boolean =>
  LocalDate.addDays(occurrence.date, offsets.releaseUntil) >= today;

/** A review enrolled for an occurrence: `pending` (not opened), `started` (opened, not ended) or `done`. */
export interface EnrolledOccurrence {
  readonly reviewId: string;
  readonly key: string;
  readonly date: LocalDate;
  readonly status: 'pending' | 'started' | 'done';
}

export interface EnrolmentPlan {
  /** Occurrences to enrol, in date order. */
  readonly enrol: readonly AnchorOccurrence[];
  /** Pending reviews to give a new occurrence (a new date, and with a followed move a new key). */
  readonly redate: readonly { readonly reviewId: string; readonly occurrence: AnchorOccurrence }[];
  /** Started reviews whose anchor moved. */
  readonly flag: readonly string[];
}

/**
 * What to do for one relationship and programme: the occurrences known now against those enrolled.
 * `canEnrol` says whether a new occurrence may be enrolled (the programme's minimum days since
 * admission); an occurrence whose release window has closed by `today` is never enrolled.
 */
export function reconcile(input: {
  readonly enrolled: readonly EnrolledOccurrence[];
  readonly current: readonly AnchorOccurrence[];
  readonly followsMoves: boolean;
  readonly offsets: StageOffsets;
  readonly today: LocalDate;
  readonly canEnrol?: (occurrence: AnchorOccurrence) => boolean;
}): EnrolmentPlan {
  const current = [...input.current].sort((a, b) => LocalDate.compare(a.date, b.date) || a.key.localeCompare(b.key));
  const byKey = new Map(current.map(entry => [entry.key, entry]));
  /** Occurrences another one extends: they no longer stand on their own. */
  const superseded = new Set(current.flatMap(entry => (entry.extends ? [entry.extends] : [])));
  const taken = new Set<string>(superseded);
  const redate: { reviewId: string; occurrence: AnchorOccurrence }[] = [];
  const flag = new Set<string>();
  const gone: EnrolledOccurrence[] = [];
  for (const entry of input.enrolled) {
    taken.add(entry.key);
    const now = byKey.get(entry.key);
    if (!now) {
      gone.push(entry);
      continue;
    }
    if (superseded.has(entry.key) || now.date === entry.date) continue;
    if (entry.status === 'pending') redate.push({ reviewId: entry.reviewId, occurrence: now });
    else if (entry.status === 'started') flag.add(entry.reviewId);
  }
  const follow = (entry: EnrolledOccurrence, to: AnchorOccurrence | undefined) => {
    if (entry.status === 'started') flag.add(entry.reviewId);
    if (entry.status !== 'pending' || !to || taken.has(to.key)) return;
    taken.add(to.key);
    redate.push({ reviewId: entry.reviewId, occurrence: to });
  };
  // An extension: the review of the occurrence it extends follows it while pending, else is flagged.
  for (const extension of current) {
    const extended = extension.extends ? input.enrolled.find(entry => entry.key === extension.extends) : undefined;
    if (extended) follow(extended, extension);
  }
  if (input.followsMoves) {
    for (const entry of gone) {
      // An occurrence that went by is not a move; one an extension took care of is done.
      if (entry.date < input.today || current.some(other => other.extends === entry.key)) continue;
      follow(entry, current.find(candidate => !taken.has(candidate.key) && candidate.date >= entry.date));
    }
  }
  const enrol = current.filter(entry => !taken.has(entry.key)
    && stillOpen(entry, input.offsets, input.today)
    && (input.canEnrol ? input.canEnrol(entry) : true));
  return { enrol, redate, flag: [...flag] };
}
