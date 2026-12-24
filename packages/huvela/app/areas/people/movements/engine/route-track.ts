/**
 * The route a Movement would be decided under, as a stage track: one stage per stage of the route
 * preview, with the people it would ask today. Pure: no Nuxt or Vue runtime import.
 *
 * - Nothing has been decided yet, so every stage is `waiting`, except a stage nobody can decide,
 *   which is `blocked` and says so.
 * - The words of a stage's state say how it is decided: its quorum, the fallback holder, or the
 *   requester's sole authority.
 * - The requester is named "You" (only a sole-authority stage asks them).
 * - The summary reads the route in one line ("You, then HR").
 */
import type { Stage } from '../../../../kernel/visual';
import type { ApprovalStagePreview, RoutePreviewView } from './types';

export interface RouteWords {
  /** A stage's name (the approvals kernel's `stageName`). */
  stageName(stage: ApprovalStagePreview): string;
  /** The quorum of a stage decided by its seats, in words. */
  quorum(stage: ApprovalStagePreview): string;
  readonly fallback: string;
  readonly soleAuthority: string;
  readonly nobody: string;
  readonly you: string;
  readonly someone: string;
  /** Two parts of the summary read in order ("{previous}, then {next}"). */
  then(previous: string, next: string): string;
}

const youIn = (stage: ApprovalStagePreview) => stage.approvers.some(approver => approver.you);

/** The route preview's stages as `StageTrack` stages. */
export function routeStages(route: RoutePreviewView | null, words: RouteWords): Stage[] {
  if (!route) return [];
  return route.stages.map((stage): Stage => {
    const blocked = stage.decidedBy === 'blocked';
    const stateLabel = blocked
      ? words.nobody
      : stage.decidedBy === 'fallback'
        ? words.fallback
        : stage.decidedBy === 'sole_authority' ? words.soleAuthority : words.quorum(stage);
    const quorum = stage.decidedBy === 'seats' && stage.quorum.kind === 'n' ? { needed: stage.quorum.count, of: stage.approvers.length } : null;
    return {
      id: stage.key,
      label: words.stageName(stage),
      state: blocked ? 'blocked' : 'waiting',
      stateLabel,
      actors: stage.approvers.map(approver => ({ name: approver.you ? words.you : approver.name ?? words.someone })),
      ...(quorum ? { quorum } : {}),
    };
  });
}

/** The route in one line: each stage by its name, or "You" where the requester decides, in order. */
export function routeSummary(route: RoutePreviewView | null, words: RouteWords): string {
  if (!route) return '';
  const parts = route.stages.map(stage => (youIn(stage) ? words.you : words.stageName(stage)));
  return parts.reduce((line, part, index) => (index === 0 ? part : words.then(line, part)), '');
}
