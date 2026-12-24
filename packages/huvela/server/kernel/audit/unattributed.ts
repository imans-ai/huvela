/**
 * Unattributed Sources: the commands declared, from a composition file, as doors through which a
 * report is recorded with no actor, so that its Audit Events say truthfully that nobody identified
 * wrote it ("your name is not stored with this report", never "anonymous").
 *
 * A door is a command, named by its operation, and it opens only when that command is the
 * outermost operation of the transaction: called from inside another command (which records its
 * own, attributed events in the same transaction) it is not a door. Inside an open door every Audit
 * Event is unattributed, the area's own and those of the kernel commands it calls (a stored scene
 * photo, a Task, an approval case), because one attributed event in the transaction would name the
 * reporter through the shared correlation id. Reading sensitive data inside a door is refused: the
 * Access Log must say who read.
 */
import type { OperationContext } from '../http';

/** A command, as `defineCommand` returns it. */
export interface UnattributedDoor {
  readonly operation: string;
  readonly kind: 'command';
}

const OPERATION_NAME = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9]*$/;

const doors = new Set<string>();

/**
 * Declares a command as an Unattributed Source: every Audit Event recorded while it is the
 * outermost operation stores no actor. Called only from the owning area's composition file.
 * Registering the same command again is harmless (the composition root may run more than once).
 * Returns the unregistration, for tests.
 *
 * ```ts
 * registerUnattributedSource(reportHazardUnattributed);
 * ```
 */
export function registerUnattributedSource(door: UnattributedDoor): () => void {
  if (door.kind !== 'command' || !OPERATION_NAME.test(door.operation)) {
    throw new TypeError('An Unattributed Source is a command, as defineCommand returns it');
  }
  doors.add(door.operation);
  return () => {
    doors.delete(door.operation);
  };
}

/** The door open on this context's transaction (its operation), or `null` when none is. */
export function openDoor(ctx: OperationContext): string | null {
  return doors.has(ctx.operation) ? ctx.operation : null;
}
