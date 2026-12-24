/**
 * Review Programmes: a standing rule that enrols each matching Employment Relationship in a review
 * when it reaches an anchor, with stage dates as offsets from the anchor date. Pure: the shape of
 * the offsets, the anchor reference and the eligibility rule, and the state machine `draft → active
 * → paused → retired`.
 *
 * - Offsets are whole days from the anchor date, negative before it: `opens` (the review leaves
 *   `pending` and its forms open), `answeringDue`, `answeringCutoff`, `conclusionDue`,
 *   `releaseFrom` and `releaseUntil`, in the same order rules as a calendar cycle's stage dates.
 * - The eligibility rule is a cycle's (closed predicates over the typed relationship predicates,
 *   inclusions and exclusions) with a minimum of days since admission in place of an admission
 *   cut-off.
 * - `draft` enrols nobody; `active` enrols; `paused` stops enrolling and resumes as `active`;
 *   `retired` is final.
 */
import { z } from 'zod';
import type { RelationshipPredicate } from '../../../../kernel/people-port';

export const PROGRAMME_STATES = ['draft', 'active', 'paused', 'retired'] as const;
export type ProgrammeState = (typeof PROGRAMME_STATES)[number];

export const STAGE_OFFSETS = ['opens', 'answeringDue', 'answeringCutoff', 'conclusionDue', 'releaseFrom', 'releaseUntil'] as const;
export type StageOffset = (typeof STAGE_OFFSETS)[number];

/** Days from the anchor date to each stage date; negative before the anchor. */
export type StageOffsets = Readonly<Record<StageOffset, number>>;

/** The furthest a stage may sit from its anchor, in days. */
export const MAX_OFFSET = 730;

const offset = z.number().int().min(-MAX_OFFSET).max(MAX_OFFSET);

export const stageOffsetsSchema = z.object({
  opens: offset,
  answeringDue: offset,
  answeringCutoff: offset,
  conclusionDue: offset,
  releaseFrom: offset,
  releaseUntil: offset,
}).strict();

export type OffsetsProblem
  = | 'opens_after_due'
    | 'cutoff_before_due'
    | 'conclusion_before_answering'
    | 'release_before_answering'
    | 'release_window_reversed';

/** What is wrong with the order of the offsets, if anything; the first problem with its field. */
export function offsetsProblem(offsets: StageOffsets): { readonly problem: OffsetsProblem; readonly field: StageOffset } | null {
  if (offsets.opens > offsets.answeringDue) return { problem: 'opens_after_due', field: 'opens' };
  if (offsets.answeringCutoff < offsets.answeringDue) return { problem: 'cutoff_before_due', field: 'answeringCutoff' };
  if (offsets.conclusionDue < offsets.answeringDue) return { problem: 'conclusion_before_answering', field: 'conclusionDue' };
  if (offsets.releaseUntil < offsets.answeringDue) return { problem: 'release_before_answering', field: 'releaseUntil' };
  if (offsets.releaseUntil < offsets.releaseFrom) return { problem: 'release_window_reversed', field: 'releaseUntil' };
  return null;
}

/** The anchor a programme enrols on: a code of the `ReviewAnchor` registry and its parameters. */
export interface ProgrammeAnchor {
  readonly kind: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

/** A programme's eligibility rule, as stored. */
export interface ProgrammeEligibility {
  /** All must hold for the same relationship on the day it is enrolled. */
  readonly predicates: readonly RelationshipPredicate[];
  /** At least this many days from admission to the anchor date; none: any. */
  readonly minDaysSinceAdmission: number | null;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
}

const NEXT: Readonly<Record<ProgrammeState, readonly ProgrammeState[]>> = {
  draft: ['active', 'retired'],
  active: ['paused', 'retired'],
  paused: ['active', 'retired'],
  retired: [],
};

/** Whether a programme may move from one state to another. */
export const canMove = (from: ProgrammeState, to: ProgrammeState): boolean => NEXT[from].includes(to);

/** Whether a programme in this state enrols relationships. */
export const enrols = (state: ProgrammeState): boolean => state === 'active';
