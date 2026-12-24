/**
 * Work Kinds and their handlers: what may be scheduled, and who runs it when it falls due.
 *
 * The owning module declares each kind once with `defineWorkKind` and registers its one handler
 * from its own composition file with `registerWorkHandler`. Both live in memory: the registry is
 * filled at boot, before any request or job.
 */
import type { z } from 'zod';
import type { CommandContext } from '../http';
import type { Id, SubjectRef } from '../ids';
import type { Duration } from '../quantities';
import type { Instant } from '../time';
import { assertWorkKindName } from './domain/rules';

/** The payload of Due Work: references (ids, codes, dates), never personal values. */
export type WorkPayload = Record<string, unknown>;

/** A declared Work Kind: its name and the schema of its payload. */
export interface WorkKind<P extends WorkPayload> {
  /** `<module>.<name>`. */
  readonly name: string;
  readonly payload: z.ZodType<P>;
}

/** Due Work as its handler receives it. */
export interface DueWork<P extends WorkPayload = WorkPayload> {
  readonly id: Id;
  readonly kind: string;
  readonly key: string;
  readonly subject: SubjectRef;
  readonly dueAt: Instant;
  readonly payload: P;
  /** 1 on the first run; more after failed runs. */
  readonly attempt: number;
  /**
   * How late the run is, when it missed the tick that should have run it (after downtime or a
   * broken chain); `null` when on time. A late handler collapses what piled up and reports a
   * missed deadline as missed instead of acting as if it were on time.
   */
  readonly lateBy: Duration | null;
}

/**
 * Runs Due Work, in a transaction of its own that also marks the row done: what it writes commits
 * only if it returns, and a throw is retried later. It re-reads state and does nothing when the
 * work is already done or no longer relevant. It may run more than once for the same row (after a
 * crash), so it must be idempotent.
 */
export type WorkHandler<P extends WorkPayload> = (ctx: CommandContext, work: DueWork<P>) => Promise<void>;

const declared = new WeakSet<object>();
const handlers = new Map<string, { kind: WorkKind<WorkPayload>; handle: WorkHandler<WorkPayload> }>();

/**
 * Declares a Work Kind, named `<module>.<name>` after the owning module; `payload` is the zod
 * schema of its payload, checked when it is scheduled and again when it runs.
 *
 * ```ts
 * export const remindApprover = defineWorkKind('time-off.remindApprover', z.object({ requestId: Id.schema }));
 * ```
 */
export function defineWorkKind<P extends WorkPayload>(name: string, payload: z.ZodType<P>): WorkKind<P> {
  assertWorkKindName(name);
  const kind = Object.freeze({ name, payload });
  declared.add(kind);
  return kind;
}

/** Refuses anything that did not come from `defineWorkKind`. */
export function assertDeclared(kind: WorkKind<WorkPayload>): void {
  if (!declared.has(kind)) throw new TypeError(`Work Kind ${String(kind?.name)} was not declared with defineWorkKind`);
}

/**
 * Registers the handler of a Work Kind; called from the owning module's composition file. A kind
 * has one handler: registering again replaces it (the composition root may run more than once).
 * Returns the unregistration, for tests.
 */
export function registerWorkHandler<P extends WorkPayload>(kind: WorkKind<P>, handle: WorkHandler<P>): () => void {
  assertDeclared(kind as unknown as WorkKind<WorkPayload>);
  const entry = { kind: kind as unknown as WorkKind<WorkPayload>, handle: handle as unknown as WorkHandler<WorkPayload> };
  handlers.set(kind.name, entry);
  return () => {
    if (handlers.get(kind.name) === entry) handlers.delete(kind.name);
  };
}

/** The registered handler of a kind, if any. */
export function handlerOf(kindName: string): { kind: WorkKind<WorkPayload>; handle: WorkHandler<WorkPayload> } | undefined {
  return handlers.get(kindName);
}
