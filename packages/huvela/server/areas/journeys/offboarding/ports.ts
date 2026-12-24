/**
 * Ports declared by operation group `offboarding` of the `journeys` area. Re-exported by the area's
 * `ports.ts`. The protection-source and Holdings registries the case reads are the engine group's
 * (`registerProtectionSource`, `registerHoldingsSource`).
 *
 * - **The pack port `journeys.offboarding`**: `plan(input)`, a pure function from the notice
 *   declared to the notice days, the last day worked, the termination date, the projected end and
 *   the legal deadlines; and `assess(findings, modality, window)`, the pack's classification of
 *   what the protection sources found. A pack without it gets the `generic` rule: the dates HR
 *   gave, the contract's or the Organization's notice days, no deadline, and the sources' findings
 *   as they report them.
 * - **The protection sources the assessment expects** (`EXPECTED_PROTECTION_SOURCES`): the areas
 *   that hold protected situations. One not registered in this installation is an `unknown` finding
 *   that HR attests, never a clear one (time off, occupational health, `rules`, and this area's own
 *   union office and employee representation, recorded outside Huvela since there are no Protection
 *   Facts for them).
 * - **`NoticeFacts`**: what payroll reads of the Notice Record through `noticeFacts`.
 */
import { definePort } from '../../../kernel/country';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';
import type { TerminationModality } from '../../people';
import type { NoticeSource, NotifyingParty, ReducedHoursOption, Regime } from './domain/model';
import type { PlanInput, PlanResult } from './domain/plan';
import type { ProtectionFinding } from '../engine/ports';

export type { PlanDeadline, PlanInput, PlanResult, PlanWarning } from './domain/plan';

/** What the pack is asked for a plan: the notice declared, for a relationship of a Modality. */
export interface OffboardingPlanQuestion extends PlanInput {
  readonly modality: TerminationModality;
  /** The relationship's start, for notice that grows with service. */
  readonly start: LocalDate;
  /** The applicable collective bargaining base date, when established by the agreement owner. */
  readonly bargainingDate?: LocalDate | null;
}

/** What a protection source found, as the pack classifies it. */
export type AssessedFinding = ProtectionFinding;

/** The port `journeys.offboarding`: both functions pure. */
export interface OffboardingPort {
  plan(question: OffboardingPlanQuestion): PlanResult;
  assess(findings: readonly AssessedFinding[], modality: TerminationModality, window: { readonly from: LocalDate; readonly until: LocalDate }): readonly AssessedFinding[];
}

export const offboardingPort = definePort<OffboardingPort>({
  name: 'journeys.offboarding',
  statutory: true,
  labelKey: 'huvela.journeys.offboarding.ports.offboarding',
});

/** The protection sources an assessment asks, registered or not. */
export const EXPECTED_PROTECTION_SOURCES = [
  'time-off.protection_facts',
  'occupational-health.unfit_at_termination',
  'rules.protection_clauses',
  'journeys.representation',
] as const;

/**
 * The Notice Record as payroll reads it: the latest revision of the relationship's case, once it is
 * disclosed. Dates only, never the reason, the assessment or a note.
 */
export interface NoticeFacts {
  readonly caseId: Id;
  readonly relationshipId: Id;
  readonly modality: TerminationModality;
  readonly revision: number;
  readonly notifyingParty: NotifyingParty;
  readonly givenAt: Instant;
  /** Whether `givenAt` is the Communication's instant (else a planned one). */
  readonly communicated: boolean;
  readonly regime: Regime;
  readonly baseDays: number;
  readonly proportionalDays: number;
  readonly source: NoticeSource;
  readonly reducedHoursOption: ReducedHoursOption | null;
  readonly lastDayWorked: LocalDate;
  readonly terminationDate: LocalDate;
  readonly projectedEnd: LocalDate | null;
  readonly pack: string;
  readonly packRelease: string | null;
}
