/**
 * The gates of closing a Time Sheet, as a pure function: the sheet's last day has passed; no
 * finding that blocks closing; no Treatment Request or Declared Time waiting; no open Contest;
 * acquisition complete or waived; and the manager's review, unless the Organization turned that
 * gate off or HR waived it. The worker's acknowledgement is never a gate.
 *
 * The computed states: an open or reviewed sheet whose gates other than the review fail is
 * `blocked`; an open sheet whose other gates pass is `ready`; a reviewed one stays `reviewed`.
 */
import type { Gate, SheetState, WaivableGate } from '../schema';

/** Findings the treatment and acquisition gates count apart, so they are never counted twice. */
const COUNTED_APART = new Set(['acquisition_gap', 'pending_treatment', 'open_contest']);

export interface GateInput {
  /** Whether the day after the sheet's last day has begun. */
  readonly ended: boolean;
  readonly blockingFindings: readonly { readonly kind: string; readonly day: string }[];
  readonly pendingTreatments: number;
  readonly openContests: number;
  /** Days still `provisional`, or carrying `acquisition_gap`. */
  readonly acquisitionGaps: number;
  readonly reviewed: boolean;
  readonly managerReviewRequired: boolean;
  readonly waived: readonly WaivableGate[];
}

export interface GateOutcome {
  readonly gate: Gate;
  readonly passed: boolean;
  readonly waived: boolean;
  /** What is in the way (findings, items, days), `0` when it passed. */
  readonly count: number;
}

export function gates(input: GateInput): GateOutcome[] {
  const waived = new Set(input.waived);
  const findings = input.blockingFindings.filter(finding => !COUNTED_APART.has(finding.kind));
  const reviewMissing = input.managerReviewRequired && !input.reviewed;
  return [
    { gate: 'period_ended', passed: input.ended, waived: false, count: input.ended ? 0 : 1 },
    { gate: 'blocking_findings', passed: findings.length === 0, waived: false, count: findings.length },
    { gate: 'pending_treatment', passed: input.pendingTreatments === 0, waived: false, count: input.pendingTreatments },
    { gate: 'open_contest', passed: input.openContests === 0, waived: false, count: input.openContests },
    { gate: 'acquisition', passed: input.acquisitionGaps === 0 || waived.has('acquisition'), waived: waived.has('acquisition'), count: input.acquisitionGaps },
    { gate: 'manager_review', passed: !reviewMissing || waived.has('manager_review'), waived: waived.has('manager_review'), count: reviewMissing ? 1 : 0 },
  ];
}

/** Whether every gate passed. */
export const canClose = (outcomes: readonly GateOutcome[]): boolean => outcomes.every(outcome => outcome.passed);

export type ComputedState = SheetState | 'ready' | 'blocked';

/** The state a list shows: `blocked` or `ready` for a sheet still open, the stored state otherwise. */
export function computedState(state: SheetState, outcomes: readonly GateOutcome[]): ComputedState {
  if (state !== 'open' && state !== 'reviewed') return state;
  const blocked = outcomes.some(outcome => outcome.gate !== 'manager_review' && outcome.gate !== 'period_ended' && !outcome.passed);
  if (blocked) return 'blocked';
  return state === 'reviewed' ? 'reviewed' : 'ready';
}
