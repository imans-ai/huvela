/**
 * Ports declared by operation group `arrangements` of the `worktime` area. Re-exported by the
 * area's `ports.ts`, the file Country Packs import.
 *
 * - The `worktime.*` Rule Parameter catalogue (`./parameters.ts`), which packs implement.
 * - `worktime.arrangements`, the pack port that checks a Working-time Arrangement against the law
 *   (`validateArrangement`): findings `block` (the Movement is refused), `warn` or `info` (shown on
 *   the Time tab). Not statutory: the `generic` pack implements it too.
 * - `worktime.absences`: what time off says about a relationship's days, implemented by time off
 *   over its `awayOn` through `registerAbsenceSource`. Until one is registered the Expected Day
 *   reads no absence and says so in its provenance (`absences: no_source`); a registered source
 *   that cannot answer makes the day `unknown`.
 * - The Planned Shift source: the published Roster Versions, registered by the `rosters` group.
 *   Until then a `rostered` schedule has no plan (`unknown`) and a pattern has no override.
 *
 * Each `register*` returns its unregistration, for tests.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';
import type { RuleValue } from '../../../kernel/rules';
import type { AbsenceInterval, ControlMode, PlannedShift } from './domain/expected';
import type { ScheduleContent, ShiftTemplateContent } from './domain/schedules';

export * from './parameters';
export type { AbsenceAnswer, AbsenceInterval, ControlMode, ExpectedKind, PlannedShift } from './domain/expected';
export { CONTROL_MODES, EXPECTED_KINDS } from './domain/expected';
export type {
  BreakRecording, BreakSegment, HolidayTreatment, ScheduleContent, ScheduleKind, Segment, ShiftTemplateContent, StandbyLocation, StandbySegment, WallTime,
  WorkSegment,
} from './domain/schedules';
export { SCHEDULE_KINDS, templateSeconds } from './domain/schedules';

// --------------------------------------------------------------------------------------------- The
// pack's check of an Arrangement

/**
 * The Rule Parameter values a check reads, by `worktime.*` key, resolved for the relationship and
 * the date when they could be (a hire resolves none: the relationship is a draft), and the keys
 * that did not resolve with their status. A pack falls back to its own values for what is missing.
 */
export interface ParameterValues {
  readonly values: Readonly<Record<string, RuleValue>>;
  readonly unresolved: readonly { readonly key: string; readonly status: string }[];
}

/** The relationship's contract as the check needs it (from contract terms and the kind). */
export interface ContractView {
  readonly kind: string;
  /** The Worker Category's code, `null` when the terms state none. */
  readonly category: string | null;
  readonly subtype: string | null;
  /** Contracted weekly hours in seconds; `null` when the terms state none. */
  readonly weeklySeconds: number | null;
}

/** How a basis is grounded, as the pack reads it: the kind of record and the pack's reason code. */
export interface BasisView {
  readonly kind: string;
  readonly reasonCode: string | null;
}

/** What `validateArrangement` reads. */
export interface ArrangementCheck {
  readonly date: LocalDate;
  readonly controlMode: ControlMode;
  readonly controlBasis: BasisView | null;
  readonly regimeBasis: BasisView | null;
  readonly schedule: { readonly content: ScheduleContent; readonly weeklySeconds: number | null };
  /** The template versions the schedule's cycle pins, by version id. */
  readonly templates: ReadonlyMap<Id, ShiftTemplateContent>;
  readonly contract: ContractView;
  /** The last shift of the previous schedule and the first of the new one, when the schedule changes; `null` until it is computed. */
  readonly transition: { readonly lastEnd: Instant; readonly firstStart: Instant } | null;
  /**
   * The function bonus of the relationship as a fraction of the salary (CLT art. 62, II), read from
   * `pay` by the composition root once `pay` exposes it; `null` while it is not known.
   */
  readonly functionBonus: { readonly fraction: string } | null;
}

/** A finding of the check: `block` refuses the Movement; `warn` and `info` are shown. */
export interface ArrangementFinding {
  /** The copy suffix under `huvela.worktime.arrangements.findings`. */
  readonly code: string;
  readonly severity: 'block' | 'warn' | 'info';
  /** The field of the Arrangement the finding is about. */
  readonly field: readonly string[];
  readonly params?: Readonly<Record<string, string | number>>;
}

/** What a Country Pack implements for Arrangements. */
export interface ArrangementRules {
  /** The `worktime.*` parameters the check reads when they resolve. */
  readonly parameters: readonly string[];
  /** Pure: inspects whole cycles and week boundaries, never averages alone. */
  validateArrangement(check: ArrangementCheck, parameters: ParameterValues): readonly ArrangementFinding[];
}

export const arrangementsPort = definePort<ArrangementRules>({
  name: 'worktime.arrangements',
  statutory: false,
  labelKey: 'huvela.worktime.arrangements.ports.arrangements',
});

// ---------------------------------------------------------------------------------------------
// Sources other groups and areas register

/** Time off's answer for a set of relationships over a range: every excused interval, or `unavailable`. */
export interface AbsenceSource {
  readonly id: string;
  excused(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }): Promise<
    | { readonly state: 'known'; readonly intervals: readonly AbsenceInterval[] }
    | { readonly state: 'unavailable' }
  >;
}

let absenceSource: AbsenceSource | null = null;

/** Registers the `worktime.absences` implementation (time off's). One at a time. */
export function registerAbsenceSource(source: AbsenceSource): () => void {
  absenceSource = source;
  return () => {
    if (absenceSource === source) absenceSource = null;
  };
}

/** The registered absence source, or `null` while time off has not registered one. */
export const registeredAbsenceSource = (): AbsenceSource | null => absenceSource;

/** The published Planned Shifts of relationships over a range (the `rosters` group). */
export interface PlannedShiftSource {
  readonly id: string;
  planned(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }): Promise<ReadonlyMap<Id, ReadonlyMap<LocalDate, PlannedShift>>>;
}

let plannedSource: PlannedShiftSource | null = null;

/** Registers the Planned Shift source (the `rosters` group). One at a time. */
export function registerPlannedShiftSource(source: PlannedShiftSource): () => void {
  plannedSource = source;
  return () => {
    if (plannedSource === source) plannedSource = null;
  };
}

/** The registered Planned Shift source, or `null` before the `rosters` group registers one. */
export const registeredPlannedShiftSource = (): PlannedShiftSource | null => plannedSource;

/**
 * The function bonus of a relationship on a date, as a fraction of its salary (CLT art. 62, II):
 * `pay`'s fixed Pay Element, read by the composition root from `pay.payFacts` (a pack cannot call
 * an area, and `worktime` sits below `pay`). `null` while it is not known.
 */
export type FunctionBonusSource = (ctx: OperationContext, input: { readonly relationshipId: Id; readonly date: LocalDate }) => Promise<{ readonly fraction: string } | null>;

let functionBonusSource: FunctionBonusSource | null = null;

/** Registers the function bonus source (from `server/composition/worktime/`). One at a time. */
export function registerFunctionBonusSource(source: FunctionBonusSource): () => void {
  functionBonusSource = source;
  return () => {
    if (functionBonusSource === source) functionBonusSource = null;
  };
}

/** The registered function bonus source, or `null` while none is registered. */
export const registeredFunctionBonusSource = (): FunctionBonusSource | null => functionBonusSource;
