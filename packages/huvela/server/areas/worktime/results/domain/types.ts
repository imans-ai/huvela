/**
 * The shapes of the calculation (ADR 0042). Pure types and closed lists, shared by the core stages,
 * the pack port and the stored results.
 *
 * - A **mark** is an effective mark of the calculation: an original punch, an included mark, the
 *   edge of Declared Time, or a derived mark (a pre-assigned break, an exception-mode mark). Derived
 *   marks are computed here and frozen in the result; they are never punches.
 * - A **slice** is an interval of the day with orthogonal tags: kind, night, day kind, overtime band,
 *   night extension and source. Overtime at night on a holiday is one slice with three tags.
 * - **Quantities** are whole seconds. Partition kinds count every worked second exactly once;
 *   overlay kinds are never added to them.
 * - A **finding** is derived from the result with a stable key; only a person's acknowledgement of
 *   it is stored, elsewhere.
 */
import type { Id } from '../../../../kernel/ids';
import type { Instant, LocalDate } from '../../../../kernel/time';

export const MARK_SOURCES = ['original', 'included', 'declared', 'pre_assigned', 'exception'] as const;
export type MarkSource = (typeof MARK_SOURCES)[number];

export const DIRECTIONS = ['in', 'out'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/** A mark the calculation uses. `id` is stable: the journal id, the treatment row id or a derived key. */
export interface Mark {
  readonly id: string;
  readonly at: Instant;
  readonly source: MarkSource;
  /** The Recorder Journal row of an original punch. */
  readonly journalId: Id | null;
  readonly recorderId: Id | null;
  /** The direction the worker declared or a `pair` hint gave; never required. */
  readonly direction: Direction | null;
  /** An Operational Day a `pair` hint names for the mark. */
  readonly dayHint: LocalDate | null;
  /** The annotations the recorder stored (`probable_duplicate`, `outside_zone`...). */
  readonly annotations: readonly string[];
}

/** A pair of marks, entry and exit. */
export interface Pair {
  readonly entry: Mark;
  readonly exit: Mark;
}

export interface TimeInterval {
  readonly from: Instant;
  readonly to: Instant;
}

export const SLICE_KINDS = ['worked', 'break', 'standby', 'declared'] as const;
export type SliceKind = (typeof SLICE_KINDS)[number];

export const DAY_KINDS = ['normal', 'rest', 'holiday'] as const;
export type DayKind = (typeof DAY_KINDS)[number];

export const OVERTIME_BANDS = ['regular', 'overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday'] as const;
export type Band = (typeof OVERTIME_BANDS)[number];

export const SLICE_SOURCES = ['punched', 'included', 'declared', 'pre_assigned', 'exception'] as const;
export type SliceSource = (typeof SLICE_SOURCES)[number];

export interface SliceTags {
  readonly night: boolean;
  readonly dayKind: DayKind;
  readonly band?: Band;
  /** Night by extension past the night window (Súmula 60 II in Brazil). */
  readonly extension?: boolean;
  readonly source: SliceSource;
  /** A standby slice's location. */
  readonly location?: 'remote' | 'on_premises';
}

export interface Slice {
  readonly from: Instant;
  readonly to: Instant;
  readonly kind: SliceKind;
  readonly tags: SliceTags;
}

/** Partition kinds: every worked second is in exactly one. */
export const PARTITION_KINDS = ['regular', 'overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday'] as const;
export type PartitionKind = (typeof PARTITION_KINDS)[number];

/** Overlay kinds: never added to the partition. */
export const OVERLAY_KINDS = ['night_clock', 'night_converted_extra', 'break_suppressed', 'standby', 'on_premises_standby'] as const;
export type OverlayKind = (typeof OVERLAY_KINDS)[number];

/** Comparison kinds against the Expected Day. */
export const COMPARISON_KINDS = ['expected', 'excused', 'deficit', 'late', 'early_leave', 'break_taken', 'worked'] as const;
export type ComparisonKind = (typeof COMPARISON_KINDS)[number];

export const QUANTITY_KINDS = [...PARTITION_KINDS, ...OVERLAY_KINDS, ...COMPARISON_KINDS] as const;
export type QuantityKind = (typeof QUANTITY_KINDS)[number];

/** Whole seconds per kind; a kind that is absent is zero. */
export type Quantities = Readonly<Partial<Record<QuantityKind, number>>>;

/** Where an overtime partition kind goes: paid, or credited to the hour bank (the plan decides). */
export type Destination = 'pay' | 'bank';

export const SEVERITIES = ['blocks_closing', 'needs_treatment', 'warning', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** The core finding catalogue; a pack adds its own codes and may raise a severity. */
export const CORE_FINDINGS = [
  'odd_marks', 'no_marks_expected_day', 'expectation_unknown', 'unattributed_punch', 'acquisition_gap',
  'rule_needs_review', 'rule_conflict', 'rule_unsupported', 'pending_treatment', 'open_contest',
  'late', 'early_leave', 'missing_hours', 'probable_duplicate', 'worked_while_absent', 'status_not_active',
  'reservation_uncovered', 'bank_shortfall',
  'unauthorised_overtime', 'over_daily_limit', 'work_on_rest_day', 'work_on_holiday',
  'short_break', 'no_break', 'rest_between_shifts_short', 'weekly_rest_missing', 'consecutive_days', 'cross_relationship_rest',
  'late_roster_change', 'unplanned_work', 'outside_core_hours',
  'outside_zone', 'clock_untrusted', 'offline_late', 'recorder_event', 'within_tolerance', 'call_out',
] as const;
export type CoreFinding = (typeof CORE_FINDINGS)[number];

/** The default severity of each core finding. */
export const DEFAULT_SEVERITY: Readonly<Record<CoreFinding, Severity>> = {
  odd_marks: 'blocks_closing',
  no_marks_expected_day: 'blocks_closing',
  expectation_unknown: 'blocks_closing',
  unattributed_punch: 'blocks_closing',
  acquisition_gap: 'blocks_closing',
  rule_needs_review: 'blocks_closing',
  rule_conflict: 'blocks_closing',
  rule_unsupported: 'blocks_closing',
  pending_treatment: 'blocks_closing',
  open_contest: 'blocks_closing',
  late: 'needs_treatment',
  early_leave: 'needs_treatment',
  missing_hours: 'needs_treatment',
  probable_duplicate: 'needs_treatment',
  worked_while_absent: 'needs_treatment',
  status_not_active: 'needs_treatment',
  reservation_uncovered: 'needs_treatment',
  bank_shortfall: 'needs_treatment',
  unauthorised_overtime: 'warning',
  over_daily_limit: 'warning',
  work_on_rest_day: 'warning',
  work_on_holiday: 'warning',
  short_break: 'warning',
  no_break: 'warning',
  rest_between_shifts_short: 'warning',
  weekly_rest_missing: 'warning',
  consecutive_days: 'warning',
  cross_relationship_rest: 'warning',
  late_roster_change: 'warning',
  unplanned_work: 'warning',
  outside_core_hours: 'warning',
  outside_zone: 'info',
  clock_untrusted: 'info',
  offline_late: 'info',
  recorder_event: 'info',
  within_tolerance: 'info',
  call_out: 'info',
};

/**
 * A finding of a day or a period. The key `(kind, relationship, date, anchor)` is stable across
 * recomputations; the cause fingerprint (mark ids and cause codes) decides whether an
 * acknowledgement still holds.
 */
export interface Finding {
  readonly kind: string;
  readonly severity: Severity;
  /** What inside the day it is about (a mark id, `entry`, `week:<date>`); `day` for the whole day. */
  readonly anchor: string;
  /** Mark ids and cause codes, sorted and joined. */
  readonly fingerprint: string;
  /** Copy parameters (seconds, dates, counts); never a personal value. */
  readonly params: Readonly<Record<string, string | number>>;
  /** Whether the finding comes from the pack's catalogue rather than the core's. */
  readonly pack: boolean;
}

export const COMPLETENESS = ['provisional', 'settled'] as const;
export type Completeness = (typeof COMPLETENESS)[number];

export const RESULT_STATES = ['complete', 'needs_review', 'unsupported'] as const;
export type ResultState = (typeof RESULT_STATES)[number];

/** A Rule Parameter's resolution as a result pins it. */
export interface ParameterPin {
  readonly key: string;
  readonly status: string;
  readonly value: string | number | boolean | null;
  readonly winner: string | null;
  readonly source: string | null;
  readonly datasets: readonly string[];
}

/** Everything a Day Result used: what makes it reproducible years later. */
export interface Manifest {
  readonly arrangementRowId: Id | null;
  readonly scheduleVersionId: Id | null;
  readonly templateVersionId: Id | null;
  readonly rosterVersionId: Id | null;
  readonly absenceRefs: readonly string[];
  readonly parameters: readonly ParameterPin[];
  readonly calendarVersions: readonly string[];
  readonly punchPolicyVersions: readonly string[];
  readonly markIds: readonly string[];
  readonly treatmentIds: readonly string[];
  readonly pack: { readonly code: string; readonly release: string };
  readonly algorithm: string;
  readonly timeZoneData: string;
  readonly resultSettingsVersion?: number;
}

/** The content of a Day Result: what the core stages and the pack's classification produced. */
export interface DayContent {
  /** Scheduled seconds before absences; absent in results pinned before analytics shipped. */
  readonly scheduledSeconds?: number | null;
  /** The zone the Operational Day is reckoned in. */
  readonly zone: string;
  /** The span a picture of the day covers: its 24 hours in the zone, widened to every mark, slice and expected segment (a night shift ends the next morning). */
  readonly window: TimeInterval;
  readonly marks: readonly Mark[];
  readonly derivedMarks: readonly Mark[];
  readonly pairs: readonly { readonly entry: string; readonly exit: string }[];
  readonly orphans: readonly string[];
  readonly slices: readonly Slice[];
  readonly quantities: Quantities;
  readonly destinations: Readonly<Partial<Record<PartitionKind, Destination>>>;
  /** Facts from the Expected Day, kept with the frozen revision for statutory exports. */
  readonly statutoryRest?: Readonly<{ weeklyRest: boolean; unjustified: boolean; holidayRest: boolean }>;
  readonly findings: readonly Finding[];
  readonly completeness: Completeness;
  readonly acquisitionEndsAt?: number;
  readonly state: ResultState;
}
