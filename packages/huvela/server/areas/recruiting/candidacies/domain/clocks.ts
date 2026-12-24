/**
 * The flags and the stage clock of a Candidacy, as pure rules:
 *
 * - **On hold** (a reason and an optional review date) and **waiting for the candidate** are two
 *   flags, neither a stage. Each is raised and lowered by a person; a closed Candidacy carries
 *   neither.
 * - **The stage clock** counts the business days a Candidacy has waited in its current stage,
 *   against the stage's expected business days. A day counts for the clock when it is a business
 *   day of the Opening's calendar, after the day the stage was entered, up to today, and no flag
 *   was up at the end of it: the flags pause the stage clock and nothing else.
 */
import { LocalDate } from '../../../../kernel/time';
import type { CandidacyState } from './model';

/** The two flags that pause the stage clock. */
export const PAUSE_KINDS = ['hold', 'waiting'] as const;
export type PauseKind = (typeof PAUSE_KINDS)[number];

/** Longest hold reason. */
export const MAX_HOLD_REASON = 500;

// ---------------------------------------------------------------------------------------------
// Flags

export interface HoldFacts {
  readonly state: CandidacyState;
  readonly onHold: boolean;
  readonly reason: string | null;
  /** The day the hold is to be reviewed, if given. */
  readonly reviewOn: LocalDate | null;
  readonly today: LocalDate;
}

export type FlagCheck<R extends string>
  = | { readonly ok: true }
    | { readonly ok: false; readonly rule: R };

/** Putting a Candidacy on hold: an active one not already on hold, with a reason and a review date not in the past. */
export function holdCheck(facts: HoldFacts): FlagCheck<'candidacy_closed' | 'already_on_hold' | 'hold_reason_required' | 'hold_reason_too_long' | 'review_date_past'> {
  if (facts.state === 'closed') return { ok: false, rule: 'candidacy_closed' };
  if (facts.onHold) return { ok: false, rule: 'already_on_hold' };
  if (facts.reason === null || facts.reason.trim() === '') return { ok: false, rule: 'hold_reason_required' };
  if (facts.reason.length > MAX_HOLD_REASON) return { ok: false, rule: 'hold_reason_too_long' };
  if (facts.reviewOn !== null && LocalDate.isBefore(facts.reviewOn, facts.today)) return { ok: false, rule: 'review_date_past' };
  return { ok: true };
}

/** Releasing a hold: an active Candidacy on hold. */
export function releaseCheck(facts: { readonly state: CandidacyState; readonly onHold: boolean }): FlagCheck<'candidacy_closed' | 'not_on_hold'> {
  if (facts.state === 'closed') return { ok: false, rule: 'candidacy_closed' };
  if (!facts.onHold) return { ok: false, rule: 'not_on_hold' };
  return { ok: true };
}

/** Raising or lowering "waiting for the candidate": an active Candidacy whose flag is not already so. */
export function waitingCheck(facts: { readonly state: CandidacyState; readonly waiting: boolean; readonly to: boolean }): FlagCheck<'candidacy_closed' | 'already_waiting' | 'not_waiting'> {
  if (facts.state === 'closed') return { ok: false, rule: 'candidacy_closed' };
  if (facts.to && facts.waiting) return { ok: false, rule: 'already_waiting' };
  if (!facts.to && !facts.waiting) return { ok: false, rule: 'not_waiting' };
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// The stage clock

/** A span a flag was up, by the dates its raising and lowering fell on; `to: null` while it is up. */
export interface PauseSpan {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface ClockFacts {
  /** The date the Candidacy entered its stage; that day itself does not count. */
  readonly enteredOn: LocalDate;
  readonly today: LocalDate;
  /** The stage's expected business days; `null`: the stage has no clock. */
  readonly expected: number | null;
  /** The dates of the range that are not business days of the Opening's calendar. */
  readonly closedDays: ReadonlySet<LocalDate>;
  /** The flags raised while in this stage (or before it and still up). */
  readonly pauses: readonly PauseSpan[];
}

export interface StageClockValue {
  /** `paused` while a flag is up; `running` otherwise. */
  readonly status: 'running' | 'paused';
  /** Business days counted in the stage. */
  readonly elapsed: number;
  readonly expected: number | null;
  /** More business days counted than the stage expects. */
  readonly overdue: boolean;
}

/** Whether a flag was up at the end of a date: raised before it and not lowered before it. */
const pausedOn = (date: LocalDate, pauses: readonly PauseSpan[]) =>
  pauses.some(pause => LocalDate.isAfter(date, pause.from) && (pause.to === null || !LocalDate.isAfter(date, pause.to)));

/** The stage clock of a Candidacy on a date. */
export function stageClock(facts: ClockFacts): StageClockValue {
  let elapsed = 0;
  for (let date = LocalDate.addDays(facts.enteredOn, 1); !LocalDate.isAfter(date, facts.today); date = LocalDate.addDays(date, 1)) {
    if (facts.closedDays.has(date) || pausedOn(date, facts.pauses)) continue;
    elapsed += 1;
  }
  const paused = facts.pauses.some(pause => pause.to === null);
  return {
    status: paused ? 'paused' : 'running',
    elapsed,
    expected: facts.expected,
    overdue: facts.expected !== null && elapsed > facts.expected,
  };
}
