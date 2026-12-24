/**
 * Ports declared by operation group `results` of the `worktime` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import.
 *
 * - `worktime.classification` (ADR 0042): the one Country Pack port of the calculation, implemented
 *   as a whole: precision (`normalise`), `tolerance`, tagging of night and day kinds (`tag`),
 *   `classifyDay`, `classifyPeriod` and `protections`. The core stages (effective marks,
 *   attribution, pairing, intervals, comparison) are the area's own and are never replaced. The
 *   check of an Arrangement is the `arrangements` group's port (`worktime.arrangements`), and the
 *   check of a roster is the `rosters` group's (`worktime.rosters`). The port is declared
 *   non-statutory so that the
 *   `generic` pack implements it from Company Policy values only (the kernel refuses a `generic`
 *   implementation of a statutory port).
 * - Registries the other groups of the area fill from their composition files:
 *   `registerTreatmentSource` (the `treatment` group: disregarded punches, included marks, pair
 *   hints, Declared Time, Justifications and pending requests), `registerOvertimeDestination` (the
 *   `bank` group: whether an overtime kind goes to pay or to the hour bank) and
 *   `registerFindingContributor` (the `closing` and `treatment` groups: findings that are not about
 *   marks, such as an open Contest). Until a group registers, the calculation reads nothing from it.
 *
 * Each `register*` returns its unregistration, for tests.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import type { ExpectedDay } from '../arrangements/domain/expected';
import type { ContractView, ParameterValues } from '../arrangements/ports';
import type {
  DayKind, Destination, Direction, Finding, Mark, PartitionKind, Quantities, Severity, Slice, TimeInterval,
} from './domain/types';

export type {
  Band, Completeness, DayContent, DayKind, Destination, Direction, Finding, Manifest, Mark, MarkSource, OverlayKind, ParameterPin, PartitionKind,
  Quantities, QuantityKind, ResultState, Severity, Slice, SliceKind, SliceSource, SliceTags, TimeInterval,
} from './domain/types';
export { CORE_FINDINGS, DEFAULT_SEVERITY, OVERLAY_KINDS, PARTITION_KINDS, QUANTITY_KINDS } from './domain/types';

// ---------------------------------------------------------------------------------------------
// The classification port

/** One expected boundary of the day (a work block's start or end) and the mark that met it. */
export interface Deviation {
  readonly boundary: 'entry' | 'exit';
  readonly expected: Instant;
  /** The paired mark, or `null` when none met the boundary. */
  readonly actual: Instant | null;
  /** Signed seconds: positive when the mark is later than expected. */
  readonly seconds: number;
}

/** The core's comparison of the worked intervals with the Expected Day (stage 5). */
export interface Comparison {
  readonly deviations: readonly Deviation[];
  readonly workedSeconds: number;
  readonly expectedSeconds: number;
  readonly lateSeconds: number;
  readonly earlyLeaveSeconds: number;
  readonly extraBeforeSeconds: number;
  readonly extraAfterSeconds: number;
  /** Worked seconds inside the expected envelope but outside any expected work block (work during a break). */
  readonly unplannedSeconds: number;
  /** Seconds of the flexible core window that were not worked, when there is one. */
  readonly outsideCoreSeconds: number;
}

/** What `tolerance` decides: whether the residuals are ignored, and the comparison that stands. */
export interface ToleranceOutcome {
  readonly applied: boolean;
  /** The residual seconds ignored when the tolerance applied (an info finding shows them). */
  readonly ignoredSeconds: number;
  readonly comparison: Comparison;
}

/** What the core knows about the days around the Operational Day. */
export interface Neighbours {
  /** The end of the last worked interval before the day's first, within the look-back. */
  readonly previousWorkEnd: Instant | null;
  /** Consecutive days with worked time ending the day before. */
  readonly consecutiveWorkedDaysBefore: number;
}

/** The sources of a worked interval. */
export type WorkedSource = 'punched' | 'included' | 'declared' | 'exception';

/** The day as the pack's `tag` and `classifyDay` read it. */
export interface DayInput {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly zone: TimeZone;
  readonly expected: ExpectedDay;
  readonly contract: ContractView;
  /** Whether the Arrangement's Control Mode and regime have the basis they name. */
  readonly basis: { readonly control: boolean; readonly regime: boolean };
  /** Worked intervals from pairs (punched or included) and Declared Time, ordered, not overlapping. */
  readonly worked: readonly (TimeInterval & { readonly source: WorkedSource })[];
  /** Gaps between worked intervals of the day, and pre-assigned breaks. */
  readonly breaks: readonly (TimeInterval & { readonly source: 'punched' | 'pre_assigned' })[];
  /** Expected standby windows, minus the worked time inside them. */
  readonly standby: readonly (TimeInterval & { readonly location: 'remote' | 'on_premises' })[];
  readonly neighbours: Neighbours;
}

/** What `classifyDay` returns: the final slices (with bands), the quantities and the findings. */
export interface DayClassification {
  readonly slices: readonly Slice[];
  readonly quantities: Quantities;
  readonly findings: readonly Finding[];
  /** Parameter keys whose absence leaves the day `needs_review`. */
  readonly needsReview: readonly string[];
}

/** One day as the period classification reads it. */
export interface DaySummary {
  readonly date: LocalDate;
  readonly dayKind: DayKind;
  readonly expectedKind: ExpectedDay['kind'];
  readonly expectedState: ExpectedDay['state'];
  readonly contractualSeconds: number;
  readonly excusedSeconds: number;
  readonly quantities: Quantities;
  readonly firstWork: Instant | null;
  readonly lastWork: Instant | null;
  /**
   * An unjustified Absence covers the day: one time off recorded (through `classifyGap` or
   * directly), read through the `worktime.absences` port. A day merely without marks is never one.
   */
  readonly unjustifiedAbsence: boolean;
}

export interface PeriodInput {
  readonly relationshipId: Id;
  /** The week's first and last date (the legal week is the pack's: Monday to Sunday by default). */
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly days: readonly DaySummary[];
  /** The end of the last work before the period, for the weekly rest. */
  readonly previousWorkEnd: Instant | null;
  readonly contract: ContractView;
  readonly flexible: boolean;
}

export interface PeriodClassification {
  /** Weekly quantities: overtime the days did not already classify, a flexible deficit, lost paid weekly rest. */
  readonly quantities: Readonly<Record<string, number>>;
  readonly findings: readonly Finding[];
  readonly needsReview: readonly string[];
}

export interface ClassificationPort {
  /** The algorithm's version, pinned in every result. */
  readonly algorithm: string;
  /** The `worktime.*` Rule Parameters the implementation reads. */
  readonly parameters: readonly string[];
  /** The first day of the legal week (1 Monday ... 7 Sunday). */
  readonly weekStartsOn: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** The precision used for calculation; never alters the stored punch. */
  normalise(marks: readonly Mark[]): readonly Mark[];
  tolerance(comparison: Comparison, parameters: ParameterValues): ToleranceOutcome;
  /** Splits the day's intervals into slices tagged with night, extension, day kind and source. */
  tag(day: DayInput, parameters: ParameterValues): readonly Slice[];
  classifyDay(day: DayInput, input: { readonly slices: readonly Slice[]; readonly tolerance: ToleranceOutcome }, parameters: ParameterValues): DayClassification;
  /** Rest between shifts, consecutive days, limits, minors and apprentices. */
  protections(day: DayInput, classification: DayClassification, parameters: ParameterValues): readonly Finding[];
  classifyPeriod(period: PeriodInput, parameters: ParameterValues): PeriodClassification;
  /** A pack's severity for a core finding, within the catalogue (it may only raise it). */
  severityOf?(kind: string): Severity | null;
}

export const classificationPort = definePort<ClassificationPort>({
  name: 'worktime.classification',
  statutory: false,
  labelKey: 'huvela.worktime.results.ports.classification',
});

// ---------------------------------------------------------------------------------------------
// Registries filled by the other groups of the area

/** What applied treatment changes for one relationship over a range (the `treatment` group). */
export interface TreatmentEffects {
  /** Original punches excluded from calculation (`disregard`). */
  readonly disregarded: ReadonlySet<Id>;
  readonly included: readonly { readonly id: string; readonly at: Instant; readonly direction: Direction | null; readonly dayHint: LocalDate | null; readonly treatmentId: Id }[];
  readonly hints: readonly { readonly journalId: Id; readonly direction: Direction | null; readonly dayHint: LocalDate | null; readonly treatmentId: Id }[];
  readonly declared: readonly { readonly id: string; readonly from: Instant; readonly to: Instant; readonly treatmentId: Id }[];
  /** Justified deviations: the day's finding of that kind is resolved. */
  readonly justified: readonly { readonly date: LocalDate; readonly deviation: string; readonly disposition: string; readonly treatmentId: Id }[];
  /** Requests still waiting on a decision, by day. */
  readonly pending: readonly { readonly date: LocalDate; readonly treatmentId: Id }[];
}

export const NO_TREATMENT: TreatmentEffects = Object.freeze({
  disregarded: new Set<Id>(),
  included: [],
  hints: [],
  declared: [],
  justified: [],
  pending: [],
});

export interface TreatmentSource {
  readonly id: string;
  effects(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }): Promise<ReadonlyMap<Id, TreatmentEffects>>;
}

/** Whether an overtime kind of a day goes to pay or to the hour bank (the `bank` group). */
export interface OvertimeDestination {
  readonly id: string;
  destinations(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }): Promise<ReadonlyMap<Id, (date: LocalDate, kind: PartitionKind) => Destination>>;
}

/** Findings of a day that come from another group's records (an open Contest, a Period Lock). */
export interface FindingContributor {
  readonly id: string;
  findings(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }): Promise<readonly { readonly relationshipId: Id; readonly date: LocalDate; readonly finding: Finding }[]>;
}

function registry<T extends { readonly id: string }>(what: string) {
  const entries = new Map<string, T>();
  return {
    register(entry: T): () => void {
      const taken = entries.get(entry.id);
      if (taken && taken !== entry) throw new TypeError(`${what} ${entry.id} is registered twice`);
      entries.set(entry.id, entry);
      return () => {
        if (entries.get(entry.id) === entry) entries.delete(entry.id);
      };
    },
    list: (): readonly T[] => [...entries.values()],
  };
}

const treatmentSources = registry<TreatmentSource>('Treatment source');
const destinations = registry<OvertimeDestination>('Overtime destination');
const contributors = registry<FindingContributor>('Finding contributor');

/** Registers what the `treatment` group's applied requests change in the calculation. */
export const registerTreatmentSource = (source: TreatmentSource): (() => void) => treatmentSources.register(source);
export const treatmentSourceList = (): readonly TreatmentSource[] => treatmentSources.list();
/** Registers where overtime goes (the `bank` group); without one, every overtime kind goes to pay. */
export const registerOvertimeDestination = (source: OvertimeDestination): (() => void) => destinations.register(source);
export const overtimeDestinationList = (): readonly OvertimeDestination[] => destinations.list();
/** Registers findings another group derives from its own records. */
export const registerFindingContributor = (source: FindingContributor): (() => void) => contributors.register(source);
export const findingContributorList = (): readonly FindingContributor[] => contributors.list();
