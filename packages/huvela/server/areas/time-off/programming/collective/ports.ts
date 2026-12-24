/**
 * The Country Pack port `time-off.collective`: the pack's review of a Collective Absence.
 * Re-exported by the group's `ports.ts`, the file packs import.
 *
 * The area tells the pack the type, the periods, the periods of the Legal Entity's other Collective
 * Absences approved or applied over a scope that meets this one's in the same calendar years, and
 * per member what it knows: the
 * relationship's kind and first day, whether the member is away on another absence in the periods,
 * the days it is away for the collective, the days its vested lots of the type hold free on the
 * first day, and the acquisition period in course. The pack answers the issues of the whole, each
 * at its fixed level (ADR 0034), and per member whether they are in, whether their days are
 * proportional (a new acquisition period starts on the first day) and how many days go beyond the
 * balance, recorded under the paid-leave type it names.
 *
 * With no implementation (the `generic` pack) a Collective Absence is a plain shutdown: every
 * member is in, with no issue and nothing split.
 */
import { definePort } from '../../../../kernel/country';
import type { DatasetPin } from '../../../../kernel/country';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import type { CheckLevel } from '../ports';

export interface CollectivePeriod {
  readonly startsOn: LocalDate;
  /** Last day, inclusive. */
  readonly endsOn: LocalDate;
}

export interface CollectiveMemberFacts {
  readonly relationshipId: Id;
  /** The Relationship Kind (`employee`, `intern`, `officer`). */
  readonly kind: string;
  /** The relationship's first day. */
  readonly startedOn: LocalDate;
  /** Away on another whole-day absence on a day of the member's periods. */
  readonly onLeave: boolean;
  /** The calendar days of the member's periods (a member hired later joins only the periods that start after their start). */
  readonly days: number;
  /** The first day the member is away for the collective. */
  readonly firstDay: LocalDate;
  /** Days the vested lots of the type hold free on `firstDay`; `null` when the area cannot tell (no lot, the opening state missing). */
  readonly vestedDays: number | null;
  /** The acquisition period in course on `firstDay`, with the unjustified absences counted in it so far; `null` when there is none. */
  readonly accruing: { readonly earnFrom: LocalDate; readonly unjustified: number } | null;
}

export interface CollectiveReviewInput {
  readonly typeCode: string;
  readonly category: string;
  readonly periods: readonly CollectivePeriod[];
  /** Periods of the Legal Entity's other approved or applied Collective Absences whose scope meets this one's, in the same calendar years. */
  readonly otherPeriods: readonly CollectivePeriod[];
  readonly members: readonly CollectiveMemberFacts[];
}

export interface CollectiveIssue {
  /** Snake-case code; copy at `huvela.pack.<pack>.time_off.collective.issues.<code>`. */
  readonly code: string;
  readonly level: CheckLevel;
  /** Values for the copy: dates and counts. */
  readonly params: Readonly<Record<string, string | number>>;
  /** The legal reference, read from the dataset. */
  readonly reference: string;
}

export interface CollectiveMemberOutcome {
  readonly relationshipId: Id;
  readonly outcome: 'include' | 'exclude';
  /** Snake-case code of why a member is out; copy at `huvela.pack.<pack>.time_off.collective.exclusions.<code>`. */
  readonly exclusion: string | null;
  /** Less than a full acquisition period: proportional days, and a new acquisition period starts on the first day. */
  readonly proportional: boolean;
  /** The days the member holds for the collective: the balance, or the proportional days; `null` when unknown. */
  readonly entitledDays: string | null;
  /** Days beyond those, recorded under the pack's paid-leave type. */
  readonly paidLeaveDays: number;
  /** Snake-case codes of warnings about the member; copy at `huvela.pack.<pack>.time_off.collective.warnings.<code>`. */
  readonly warnings: readonly string[];
}

export type CollectiveReview
  = | {
    readonly status: 'reviewed';
    readonly issues: readonly CollectiveIssue[];
    readonly members: readonly CollectiveMemberOutcome[];
    /** The type the days beyond the balance are recorded under. */
    readonly paidLeaveTypeCode: string;
    readonly pins: readonly DatasetPin[];
  }
  | { readonly status: 'stale_dataset'; readonly key: string; readonly coverageUntil: LocalDate };

export interface CollectiveAbsenceRules {
  review(input: CollectiveReviewInput): CollectiveReview;
}

export const collectiveAbsencePort = definePort<CollectiveAbsenceRules>({
  name: 'time-off.collective',
  statutory: true,
  labelKey: 'huvela.time_off_collective.ports.collective',
});
