/**
 * An Approval Case's route as the stages of a stage track. Pure: no Nuxt or Vue runtime import.
 *
 * Each stage of the case's route, in route order, with what the current round holds for it: its
 * steps (the seats asked, fallback and escalation included), the decisions made in it, who acted
 * and for whom, the quorum, the earliest due date of a pending step and whether it is overdue, and
 * the lock of a stage a Country Pack requires.
 *
 * - The case's stage is `current`, `returned` while the requester revises, `blocked` while nobody
 *   can decide it; a closed case marks the stage it stopped in `blocked` with the case's state in
 *   words (rejected, withdrawn, expired, cancelled).
 * - An earlier stage with steps is `done`; one without (its conditions did not hold, or the pack it
 *   needs is not the subject's) is `skipped`; a later stage is `waiting` while the case is open and
 *   `skipped`, "not reached", once it is closed.
 */
import type { Stage, StageState } from '../visual';
import { type CaseTrail, type StageDefinition, type TrailDecision, type TrailStep, stageName } from './forms';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** A stage of the track with the trail's rows behind it, for what the page docks beneath. */
export interface CaseStage extends Stage {
  readonly index: number;
  readonly definition: StageDefinition;
  readonly steps: readonly TrailStep[];
  readonly decisions: readonly TrailDecision[];
}

export const stageIdOf = (index: number) => `stage-${index}`;

function quorumOf(definition: StageDefinition, seats: number): Stage['quorum'] {
  const of = seats > 0 ? seats : definition.approvers.length;
  const needed = definition.quorum.kind === 'all' ? of : definition.quorum.kind === 'any' ? 1 : definition.quorum.count;
  return of > 1 ? { needed: Math.min(needed, of), of } : null;
}

function stateOf(trail: CaseTrail, index: number, steps: readonly TrailStep[], t: Translate): { state: StageState; stateLabel: string | null } {
  const open = trail.state === 'pending' || trail.state === 'returned';
  const closedLabel = t(`huvela.approvals.states.${trail.state}`);
  if (open && trail.stageIndex !== null) {
    if (index === trail.stageIndex) {
      if (trail.state === 'returned') return { state: 'returned', stateLabel: null };
      return { state: trail.blocked ? 'blocked' : 'current', stateLabel: null };
    }
    if (index < trail.stageIndex) return { state: steps.length > 0 ? 'done' : 'skipped', stateLabel: null };
    return { state: 'waiting', stateLabel: null };
  }
  if (steps.length === 0) return { state: 'skipped', stateLabel: trail.state === 'approved' ? null : t('huvela.approvals.track.not_reached') };
  if (steps.some(step => step.state === 'rejected')) return { state: 'blocked', stateLabel: t('huvela.approvals.states.rejected') };
  if (steps.some(step => step.state === 'pending' || step.state === 'withdrawn')) return { state: 'blocked', stateLabel: closedLabel };
  return { state: 'done', stateLabel: null };
}

/** The stages of a case's route for `StageTrack`, with the rows of the current round behind each. */
export function caseStages(trail: CaseTrail, t: Translate, someone: string): CaseStage[] {
  return trail.route.stages.map((definition, index) => {
    const steps = trail.steps.filter(step => step.round === trail.round && step.stageIndex === index && step.state !== 'removed');
    const stepIds = new Set(steps.map(step => step.id));
    const decisions = trail.decisions.filter(decision => decision.round === trail.round && stepIds.has(decision.stepId));
    const pending = steps.filter(step => step.state === 'pending');
    const due = pending.map(step => step.dueOn).filter((date): date is string => date !== null).sort()[0] ?? null;
    return {
      id: stageIdOf(index),
      index,
      definition,
      steps,
      decisions,
      label: stageName(definition, t),
      ...stateOf(trail, index, steps, t),
      actors: decisions.map(decision => ({
        name: decision.actor.name ?? someone,
        onBehalfOf: decision.onBehalfOf ? decision.onBehalfOf.name ?? someone : null,
        at: decision.decidedAt,
      })),
      quorum: quorumOf(definition, steps.filter(step => step.seatKind === 'seat').length),
      dueOn: due,
      overdue: pending.some(step => step.overdue),
      lockedReason: definition.requiredBy ? t('huvela.approvals.track.locked', { pack: definition.requiredBy.toUpperCase() }) : null,
    };
  });
}
