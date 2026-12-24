/**
 * The pure part of `StageTrack`: its input shapes, the icon of each state (so that a state is never
 * told by colour alone) and the stage selected when the page has not chosen one. No Vue or Nuxt
 * runtime import.
 */

export const STAGE_STATES = ['done', 'current', 'waiting', 'skipped', 'returned', 'blocked'] as const;
export type StageState = (typeof STAGE_STATES)[number];

/** Someone who acted in a stage, and when (an instant, ISO 8601). */
export interface StageActor {
  readonly name: string;
  /** Whom they acted for. */
  readonly onBehalfOf?: string | null;
  readonly at?: string | null;
}

export interface Stage {
  readonly id: string;
  readonly label: string;
  readonly state: StageState;
  /** Words for the state when the page has a more exact one than the state's own (a rejected stage is `blocked`, "Rejected"). */
  readonly stateLabel?: string | null;
  readonly actors?: readonly StageActor[];
  readonly quorum?: { readonly needed: number; readonly of: number } | null;
  /** A calendar date. */
  readonly dueOn?: string | null;
  readonly overdue?: boolean;
  /** Why the stage cannot be changed or removed. */
  readonly lockedReason?: string | null;
  readonly findings?: number | null;
}

/** The copy a stage track shows; the page supplies it in its locale. */
export interface StageTrackCopy {
  /** The list's accessible name. */
  readonly title: string;
  readonly states: Readonly<Record<StageState, string>>;
  /** The mark of the current stage ("Current stage"). */
  readonly current: string;
  readonly quorum: (needed: number, of: number) => string;
  readonly due: (date: string) => string;
  readonly overdue: string;
  readonly onBehalfOf: (name: string) => string;
  readonly findings: (count: number) => string;
  /** An instant (`at`) as the reader reads it. */
  readonly instant: (at: string) => string;
}

export const STAGE_ICONS: Readonly<Record<StageState, string>> = {
  done: 'i-lucide-check',
  current: 'i-lucide-circle-dot',
  waiting: 'i-lucide-circle-dashed',
  skipped: 'i-lucide-circle-slash',
  returned: 'i-lucide-corner-up-left',
  blocked: 'i-lucide-octagon-x',
};

/** The stage shown beneath the track when the page has not chosen one: the current one, else the last that is not waiting, else the first. */
export function defaultStage(stages: readonly Stage[]): string | null {
  const current = stages.find(stage => stage.state === 'current' || stage.state === 'blocked' || stage.state === 'returned');
  if (current) return current.id;
  const reached = stages.filter(stage => stage.state !== 'waiting').at(-1);
  return (reached ?? stages[0])?.id ?? null;
}

/** The index the track shows as reached (earlier stages are drawn as completed), `-1` before the first. */
export function reachedIndex(stages: readonly Stage[]): number {
  const current = stages.findIndex(stage => stage.state === 'current' || stage.state === 'blocked' || stage.state === 'returned');
  if (current >= 0) return current;
  let last = -1;
  stages.forEach((stage, index) => {
    if (stage.state === 'done' || stage.state === 'skipped') last = index;
  });
  return last;
}
