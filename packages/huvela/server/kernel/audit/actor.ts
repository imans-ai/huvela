/** The actor columns shared by audit events and access-log entries. */
import type { Context, OperationContext } from '../http';
import { openDoor } from './unattributed';

export function actorColumns(ctx: Context) {
  const { actor } = ctx;
  return actor.kind === 'user'
    ? { actorKind: 'user' as const, actorId: actor.userId, actsAsUserId: null, actorLabel: null }
    : { actorKind: 'machine' as const, actorId: actor.principalId, actsAsUserId: actor.actsAsUserId ?? null, actorLabel: actor.label };
}

/**
 * The actor columns of an audit event: the context's actor, or, while an Unattributed Source is
 * the transaction's door, no actor at all. The actor id then names the door (a command, never a
 * person), and nothing of the session's user or machine principal is kept.
 */
export function auditActorColumns(ctx: OperationContext) {
  const door = openDoor(ctx);
  if (door === null) return actorColumns(ctx);
  return { actorKind: 'unattributed' as const, actorId: door, actsAsUserId: null, actorLabel: null };
}

/** Whether a context is a command's (the type says so; this checks it at run time too). */
export function isCommandContext(ctx: object): boolean {
  return typeof (ctx as { expectVersion?: unknown }).expectVersion === 'function';
}
