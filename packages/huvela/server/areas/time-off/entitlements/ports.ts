/**
 * Ports declared by operation group `entitlements` of the `time-off` area. Re-exported by the
 * area's `ports.ts`, the file Country Packs import.
 *
 * - `entitlementRegimesPort` (`time-off.regimes`, statutory): a Country Pack's Entitlement Regimes
 *   (ADR 0031). A regime is a pure function of the relationship's facts: `evaluate` returns every
 *   period the statute grants up to a date, each identified by its sequence, with its basis and the
 *   datasets it read. The area replays it in full and reconciles the answer into lots and
 *   `regime_adjustment` entries; it never stores what a regime would recompute. The `generic` pack
 *   implements none, so every regime answer there is `unsupported`. The Brazilian regimes are
 *   `br.clt_vacation` and `br.intern_recess`, and their `review` and `settle`.
 * - The work-pattern provider: `registerWorkPattern` lets time tracking answer, per date, whether a
 *   relationship works, its scheduled hours and its rest day, and the hours it worked. Without a
 *   provider the calendar kernel's `labour` day kind and the nominal daily duration answer, and
 *   every count says "assumed".
 * - Rule Parameter `time-off.workday_nominal_duration`: the nominal daily duration the fallback
 *   uses (a Company Policy; eight hours when nothing resolves, marked "assumed").
 */
import type { DatasetPin } from '../../../kernel/country';
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineRuleParameter } from '../../../kernel/rules';
import type { LocalDate } from '../../../kernel/time';
import type { LotBasis } from './schema';

// ---------------------------------------------------------------------------------------------
// Entitlement Regimes

/** One period a regime grants, identified by its sequence so it keeps its identity when its dates move. */
export interface RegimePeriod {
  readonly sequence: number;
  readonly earnFrom: LocalDate;
  readonly earnTo: LocalDate;
  /** The day the quantity can first be used (the end of the earning period for a vesting regime). */
  readonly availableFrom: LocalDate;
  /** The concession deadline: a deadline, not an expiry. */
  readonly useBy: LocalDate | null;
  /** The first day it can no longer be used, when the statute has one. */
  readonly expiresOn: LocalDate | null;
  readonly state: 'accruing' | 'vested' | 'forfeited' | 'needs_review';
  /** Exact decimal: what the statute grants for the period (or has granted so far while accruing). */
  readonly entitled: string;
  readonly basis: LotBasis;
  /** Copy key of why it is forfeited or needs review. */
  readonly reasonKey?: string | null;
}

/** The facts a regime reads: the relationship's, its absences', and the resolved parameters. */
export interface RegimeInput {
  readonly relationship: {
    readonly id: Id;
    readonly start: LocalDate;
    readonly end: LocalDate | null;
    readonly kind: string;
    readonly category: string;
  };
  /** The opening state when the relationship was imported mid-period; `null` when Huvela holds its history. */
  readonly anchor: { readonly sequence: number; readonly earnFrom: LocalDate } | null;
  /** Absence segments overlapping the relationship's span, with their category and provisional flag. */
  readonly segments: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate; readonly category: string; readonly provisional: boolean }[];
  /** Dates of unjustified absence. */
  readonly unjustifiedDays: readonly LocalDate[];
  /**
   * The collective vacations of the regime's type the relationship took with proportional days (the
   * programming group's Collective Absences): the pack may close the period in course the day
   * before `startsOn` and start a new one on `returnOn`. Known before they happen, so a period can
   * be closed ahead. Absent or empty: none.
   */
  readonly collectiveRestarts?: readonly { readonly startsOn: LocalDate; readonly returnOn: LocalDate }[];
  /** Rule Parameters the regime declares, already resolved for the relationship. */
  readonly parameters: Readonly<Record<string, string | number | boolean>>;
  readonly asOf: LocalDate;
}

export type RegimeEvaluation
  = | { readonly status: 'evaluated'; readonly periods: readonly RegimePeriod[]; readonly pins: readonly DatasetPin[] }
    | { readonly status: 'needs_review'; readonly reasonKey: string; readonly periods: readonly RegimePeriod[]; readonly pins: readonly DatasetPin[] }
    | { readonly status: 'unsupported'; readonly reasonKey: string };

export interface RegimeDeclaration {
  /** `br.clt_vacation`. */
  readonly code: string;
  readonly labelKey: string;
  /** The statutory Absence Type code whose lots it feeds. */
  readonly absenceTypeCode: string;
  readonly unit: 'calendar_days' | 'working_days' | 'hours';
  /** The Rule Parameters it reads, resolved by the area before `evaluate`. */
  readonly parameters: readonly string[];
  /** Whether it covers a relationship of this kind and Worker Category. */
  covers(relationship: { readonly kind: string; readonly category: string }): 'supported' | 'unsupported';
}

export interface EntitlementRegimes {
  readonly regimes: readonly RegimeDeclaration[];
  evaluate(code: string, input: RegimeInput): RegimeEvaluation;
}

export const entitlementRegimesPort = definePort<EntitlementRegimes>({
  name: 'time-off.regimes',
  statutory: true,
  labelKey: 'huvela.time_off_entitlements.ports.regimes',
});

// ---------------------------------------------------------------------------------------------
// Work pattern

/** What one date is for a relationship, as time tracking knows it. */
export interface WorkDayAnswer {
  readonly date: LocalDate;
  readonly working: boolean;
  /** Exact decimal hours scheduled that day. */
  readonly scheduledHours: string;
  readonly restDay: boolean;
}

export interface WorkPatternProvider {
  /** The days of a range, or `unknown` when no schedule covers the relationship. */
  workPattern(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<readonly WorkDayAnswer[] | 'unknown'>;
  /** Hours worked in a settled range (exact decimal), or `unknown`. */
  hoursWorked(ctx: OperationContext, input: { relationshipId: Id; from: LocalDate; to: LocalDate }): Promise<string | 'unknown'>;
}

let workPatternProvider: WorkPatternProvider | null = null;

/** Registers the work-pattern provider (time tracking's composition file). Returns the unregistration, for tests. */
export function registerWorkPattern(provider: WorkPatternProvider): () => void {
  workPatternProvider = provider;
  return () => {
    if (workPatternProvider === provider) workPatternProvider = null;
  };
}

/** The registered provider, or `null` while time tracking does not exist. */
export function workPattern(): WorkPatternProvider | null {
  return workPatternProvider;
}

// ---------------------------------------------------------------------------------------------
// Rule Parameters

export const nominalWorkdayParameter = defineRuleParameter({
  key: 'time-off.workday_nominal_duration',
  type: 'duration',
  unit: 'second',
  labelKey: 'huvela.time_off_entitlements.parameters.workday_nominal_duration',
});
