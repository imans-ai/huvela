/**
 * Ports declared by operation group `development` of the `performance` area:
 * the registries through which other areas contribute to a Development Plan. Re-exported by the
 * area's `ports.ts`; registered from the contributing area's composition
 * file (`learning` and `career`).
 *
 * - **Action kinds** (`registerDevelopmentActionKind`): `learning`'s `learning.course` and
 *   `learning.certification`. A contributed kind names the client picker that chooses its
 *   reference and says the status of an action from that reference (`status`, read under the
 *   viewer's own access; `null` when it does not know, and the stored state is shown). The
 *   status of a contributed action is derived: nobody records it by hand. `added` and `withdrawn`
 *   run inside the plan's command when such an action is added, or cancelled with its plan
 *   (`learning` opens and withdraws its Learning Assignment there). A `completion` event is
 *   reconciled idempotently by reference: every open action naming it becomes `done`.
 * - **Objective reference kinds** (`registerObjectiveReferenceKind`): `career`'s
 *   `career.target_job`. `status` says whether the objective is met (a `job_change` to that Job
 *   applied); `null`, unknown. A kind with no registration renders its objectives as unavailable.
 *
 * Keys are `<module folder>.<snake_case>`; the shipped kinds (`course`, `practice`...) are the
 * group's own and cannot be registered.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { EventData, EventType } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';
import { type ActionState, isShippedKind } from './domain/plans';

const KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9_]*$/;

/** What a contributed kind is asked about: the plan's Person and the action's reference. */
export interface ContributedRef {
  readonly personId: Id;
  readonly ref: string;
}

/** A contributed action's status as its owner reads it, with the label and page of its reference. */
export interface ContributedStatus {
  readonly state: ActionState;
  readonly label?: string | null;
  readonly href?: string | null;
}

export interface DevelopmentActionKind<D extends EventData = EventData> {
  /** `<module folder>.<snake_case>` (`learning.course`). */
  readonly key: string;
  readonly labelKey: string;
  /** The id of the client picker the contributing area registers (`registerDevelopmentPicker`). */
  readonly picker: string;
  /** The status of an action naming `ref`, under the viewer's access; `null` when unknown. */
  status(ctx: OperationContext, ref: ContributedRef & { readonly actionId: Id }): Promise<ContributedStatus | null>;
  /** Runs inside the command that adds such an action (`learning` opens its Learning Assignment). */
  added?(ctx: CommandContext, input: ContributedRef & { readonly actionId: Id; readonly relationshipId: Id; readonly dueOn: LocalDate | null }): Promise<void>;
  /** Runs inside the command that cancels the action or its plan (`learning` withdraws that assignment only). */
  withdrawn?(ctx: CommandContext, input: ContributedRef & { readonly actionId: Id }): Promise<void>;
  /** The event that completes an action, and the reference it completes (`null`: none). */
  readonly completion?: { readonly event: EventType<D>; refOf(data: D): string | null };
}

export interface ObjectiveReferenceStatus {
  readonly met: boolean;
  readonly label?: string | null;
  readonly href?: string | null;
}

export interface ObjectiveReferenceKind {
  /** `<module folder>.<snake_case>` (`career.target_job`). */
  readonly key: string;
  readonly labelKey: string;
  readonly picker: string;
  /** Whether an objective naming `ref` is met, under the viewer's access; `null` when unknown. */
  status(ctx: OperationContext, ref: ContributedRef): Promise<ObjectiveReferenceStatus | null>;
}

const actionKinds = new Map<string, DevelopmentActionKind>();
const referenceKinds = new Map<string, ObjectiveReferenceKind>();

function checkKey(key: string, what: string): void {
  if (!KEY.test(key) || isShippedKind(key)) throw new TypeError(`A ${what} is keyed <module folder>.<snake_case>, not "${key}"`);
}

/** Store the kind for lookups. Its completion subscriber is wired in registration.ts. */
export function registerActionKind<D extends EventData>(kind: DevelopmentActionKind<D>): () => void {
  checkKey(kind.key, 'development action kind');
  const stored = kind as unknown as DevelopmentActionKind;
  actionKinds.set(kind.key, stored);
  return () => {
    if (actionKinds.get(kind.key) === stored) actionKinds.delete(kind.key);
  };
}

/** Registers an objective reference kind. Registering the same key again replaces it. Returns the removal, for tests. */
export function registerObjectiveReferenceKind(kind: ObjectiveReferenceKind): () => void {
  checkKey(kind.key, 'objective reference kind');
  referenceKinds.set(kind.key, kind);
  return () => {
    if (referenceKinds.get(kind.key) === kind) referenceKinds.delete(kind.key);
  };
}

/** A contributed action kind, if its owner registered it. */
export function developmentActionKind(key: string): DevelopmentActionKind | null {
  return actionKinds.get(key) ?? null;
}

export function developmentActionKinds(): readonly DevelopmentActionKind[] {
  return [...actionKinds.values()];
}

/** An objective reference kind, if its owner registered it. */
export function objectiveReferenceKind(key: string): ObjectiveReferenceKind | null {
  return referenceKinds.get(key) ?? null;
}

export function objectiveReferenceKinds(): readonly ObjectiveReferenceKind[] {
  return [...referenceKinds.values()];
}
