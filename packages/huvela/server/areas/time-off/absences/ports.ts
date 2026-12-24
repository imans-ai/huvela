/**
 * Ports declared by operation group `absences` of the `time-off` area (ADR 0030, ADR 0032).
 * Re-exported by the area's `ports.ts`, the file Country Packs import.
 *
 * - `absenceTreatmentPort` (`time-off.treatment`): splits an absence into segments and answers the
 *   legal treatment of each (contract effect, payer, what it counts for, provisional or final),
 *   which the area pins on the immutable segment. The `generic` pack answers from the effects the
 *   type declares.
 * - `absenceCollisionsPort` (`time-off.collisions`): what a whole-day collision of two absences of
 *   one relationship does. The `generic` pack answers `refuse`.
 */
import { type DatasetPin, definePort } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import type { AbsenceCategory, AbsenceUnit, DeclaredEffects, TypeSource } from '../types/ports';

/** What an absence does to the contract on a date. `none` means no absence, not that work happened. */
export const CONTRACT_EFFECTS = ['none', 'interruption', 'suspension'] as const;
export type ContractEffect = (typeof CONTRACT_EFFECTS)[number];

/** Who pays the days of a segment; `pending` while a third party has not decided. */
export const PAYERS = ['employer', 'social_security', 'employer_reimbursed', 'none', 'pending'] as const;
export type Payer = (typeof PAYERS)[number];

/** A counted effect the pack may not know yet. */
export type Counts = boolean | 'needs_review';

/**
 * The legal treatment of a segment, as the pack answers it and the area pins it (ADR 0032). A
 * `type`, so that it is a JSON value stored on the segment.
 */
export type Treatment = {
  readonly contractEffect: ContractEffect;
  readonly payer: Payer;
  readonly serviceTimeCounts: Counts;
  readonly countsForVacationAcquisition: Counts;
  readonly countsForAnnualBonus: Counts;
  readonly depositsDue: Counts;
  /** `provisional` while a later decision may change it (a benefit pending). */
  readonly status: 'provisional' | 'final';
  /** Copy key explaining the treatment, in the pack's locale file. */
  readonly basisKey: string;
  /** The legal source the pack cites, as text, or `null`. */
  readonly legalSource: string | null;
  /** The pack and release that answered, and the datasets read. */
  readonly pack: string;
  readonly release: string;
  readonly pins: readonly DatasetPin[];
};

/** The type of an absence as the treatment and collision ports see it. */
export interface TreatedType {
  readonly code: string;
  readonly source: TypeSource;
  readonly category: AbsenceCategory;
  readonly unit: AbsenceUnit;
  /** For an Organization type, or a `generic` starter type. */
  readonly effects: DeclaredEffects | null;
}

/** What the pack is told about an absence to split it. */
export interface SegmentPlanInput {
  readonly type: TreatedType;
  readonly startsOn: LocalDate;
  /** Last day, inclusive; `null` while the end is open. */
  readonly endsOn: LocalDate | null;
  /** Whether the absence covers part of one day only. */
  readonly partialDay: boolean;
  /**
   * Days of a linked earlier spell already paid by the employer, as the clinical link says
   * ("employer-paid days already used: N"); 0 for an unlinked spell.
   */
  readonly employerPaidDaysUsed: number;
}

/** A stretch of an absence with one treatment, as the pack plans it. */
export interface PlannedSegment {
  /** The segment kind, a code of the pack (`employer_paid`, `benefit_pending`) or `main`. */
  readonly kind: string;
  readonly startsOn: LocalDate;
  /** Last day, inclusive; `null` for an open end. */
  readonly endsOn: LocalDate | null;
  readonly treatment: Treatment;
}

/** The port `time-off.treatment`. */
export interface AbsenceTreatmentPort {
  /**
   * Splits an absence into consecutive segments that cover it exactly, each with its treatment.
   * A pack that cannot answer for a type returns one segment whose treatment is `provisional`
   * with `needs_review` counts.
   */
  segments(input: SegmentPlanInput): readonly PlannedSegment[];
}

export const absenceTreatmentPort = definePort<AbsenceTreatmentPort>({
  name: 'time-off.treatment',
  statutory: false,
  labelKey: 'huvela.time_off.absences.ports.treatment',
});

/** What a collision of two whole-day absences does. */
export const COLLISION_OUTCOMES = ['refuse', 'interrupt_return', 'interrupt_forfeit', 'evidence_only', 'needs_review'] as const;
export type CollisionOutcome = (typeof COLLISION_OUTCOMES)[number];

/** One side of a collision. */
export interface CollidingAbsence {
  readonly typeCode: string;
  readonly category: AbsenceCategory;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
}

export interface CollisionAnswer {
  readonly outcome: CollisionOutcome;
  /** Copy key explaining the answer, in the pack's locale file. */
  readonly reasonKey: string;
}

/** The port `time-off.collisions`. */
export interface AbsenceCollisionsPort {
  /** What recording `incoming` over the running absence does. */
  resolveCollision(running: CollidingAbsence, incoming: CollidingAbsence): CollisionAnswer;
}

export const absenceCollisionsPort = definePort<AbsenceCollisionsPort>({
  name: 'time-off.collisions',
  statutory: false,
  labelKey: 'huvela.time_off.absences.ports.collisions',
});
