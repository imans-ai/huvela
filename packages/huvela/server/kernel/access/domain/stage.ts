/**
 * The Actor Stage (ADR 0081), as pure functions: what a signed-in person linked to a Person may do
 * given that Person's relationships, until the Host offers Guest sessions.
 *
 * - `pre_hire` when none of the Person's relationships has started (a Person with none at all
 *   included): only what was registered for hiring participation;
 * - `former` when every one has ended: only the own records registered for former workers;
 * - `worker` otherwise, which is what a capability allows by default.
 *
 * A Person with one relationship in force is a worker whatever their other relationships are. An
 * actor linked to no Person has no stage: they act through Grants alone, as ADR 0008 has it.
 */
import { LocalDate } from '../../time';

export const ACTOR_STAGES = ['pre_hire', 'worker', 'former'] as const;
export type ActorStage = (typeof ACTOR_STAGES)[number];

/** The stages a capability is allowed in unless its owner registered others. */
export const DEFAULT_STAGES: readonly ActorStage[] = Object.freeze(['worker'] as const);

/** One relationship of the Person, with its first and last days (`end` null: open-ended). */
export interface StageRelationship {
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

/**
 * The stage of a linked actor on `today`, from the number of the Person's relationships in force
 * that day and every confirmed relationship they have had or will have.
 */
export function actorStage(input: { readonly inForce: number; readonly history: readonly StageRelationship[]; readonly today: LocalDate }): ActorStage {
  if (input.inForce > 0) return 'worker';
  const started = input.history.filter(item => LocalDate.compare(item.start, input.today) <= 0);
  if (started.length === 0) return 'pre_hire';
  const ended = (item: StageRelationship) => item.end !== null && LocalDate.compare(item.end, input.today) < 0;
  return input.history.every(ended) ? 'former' : 'worker';
}

/**
 * The stage list a capability is registered with, checked and in a fixed order: known stages, no
 * repeats, and `worker` always among them (the list opens the confined stages; it never takes
 * anything away from a worker).
 */
export function stageList(code: string, stages: readonly string[] | undefined): readonly ActorStage[] {
  if (stages === undefined) return DEFAULT_STAGES;
  const unknown = stages.filter(item => !(ACTOR_STAGES as readonly string[]).includes(item));
  if (unknown.length > 0) throw new TypeError(`Capability ${code}: ${unknown.join(', ')} is not an Actor Stage`);
  if (!stages.includes('worker')) throw new TypeError(`Capability ${code}: the stage list always includes worker`);
  return Object.freeze(ACTOR_STAGES.filter(item => stages.includes(item)));
}

/** Whether a capability with this stage list is open to an actor in `stage` (no stage: not confined). */
export function stageAllows(stages: readonly ActorStage[], stage: ActorStage | null): boolean {
  return stage === null || stages.includes(stage);
}
