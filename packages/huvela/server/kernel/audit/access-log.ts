/**
 * The access-log store (ADR 0011): one row per read, download, export or read-link issuance that
 * returned a sensitive Data Class, saying who, allowed by which Grant or rule, through which entry
 * point, which class, and which subjects (their ids, or their count and the query when there were
 * many). Never values.
 *
 * Only kernel modules call this: the access projection of the access kernel (which also logs the
 * documents kernel's read links), and the privacy kernel for a data-subject export and a read of a
 * restricted record. It is how reading sensitive data cannot go unlogged, not something areas
 * write. Inside an Unattributed Source (`unattributed.ts`) it refuses: a read of sensitive data
 * always names its reader.
 */
import type { DataClass } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { type Id, type SubjectKind, newId, subjectKinds } from '../ids';
import { loggedClasses, shapeSubjects } from './domain/records';
import { actorColumns } from './actor';
import { type QueryDescriptor, accessLog } from './schema';
import { openDoor } from './unattributed';

export type AccessKind = (typeof accessLog.$inferInsert)['access'];

export interface AccessLogEntry {
  /** The Grant that allowed the access, or the rule when no Grant did (`access.self`, `access.break_glass`). */
  readonly allowedBy: { readonly grantId: Id } | { readonly rule: string };
  readonly access: AccessKind;
  /** The classes the access returned; only the sensitive ones are logged, one row each. */
  readonly dataClasses: readonly DataClass[];
  readonly subjects: {
    readonly kind: SubjectKind | string;
    readonly ids: readonly Id[];
    /** The Persons whose data was returned, when the caller knows them. */
    readonly personIds?: readonly Id[];
    /** The filters of a list (codes and ids, never values); required above 100 subjects. */
    readonly query?: QueryDescriptor;
  };
  /** Default: the operation of the context. A read link names itself (`documents.readLink`). */
  readonly entryPoint?: string;
  /** The reader's reason, for a read that requires one; every class returned is then logged. */
  readonly reason?: string | null;
  /** A module contract may require logging every returned class without asking for a reason. */
  readonly logAllClasses?: boolean;
}

const RULE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

/** Writes the access-log rows of one access; returns how many (none when no class was sensitive). */
export async function writeAccessLog(ctx: OperationContext, entry: AccessLogEntry): Promise<number> {
  const reason = entry.reason?.trim() || null;
  const classes = loggedClasses(entry.dataClasses, { all: reason !== null || entry.logAllClasses === true });
  if (classes.length === 0) return 0;
  const door = openDoor(ctx);
  if (door !== null) throw new TypeError(`${door} is an Unattributed Source: it cannot read sensitive data, whose reader the access log must name`);
  const allowedBy = 'grantId' in entry.allowedBy
    ? { grantId: entry.allowedBy.grantId, rule: null }
    : { grantId: null, rule: entry.allowedBy.rule };
  if (allowedBy.rule !== null && !RULE.test(allowedBy.rule)) throw new TypeError(`An access rule is <module>.<rule>, not "${allowedBy.rule}"`);
  const subjects = shapeSubjects(entry.subjects);
  const { actorKind, actorId, actsAsUserId } = actorColumns(ctx);
  await ctx.tx.insert(accessLog).values(classes.map(dataClass => ({
    id: newId(),
    organizationId: ctx.organization.id,
    occurredAt: ctx.clock.now(),
    actorKind,
    actorId,
    actsAsUserId,
    ...allowedBy,
    entryPoint: entry.entryPoint ?? ctx.operation,
    access: entry.access,
    dataClass: dataClass as (typeof accessLog.$inferInsert)['dataClass'],
    subjectKind: subjectKinds.parse(entry.subjects.kind),
    ...subjects,
    reason,
    correlationId: ctx.correlationId,
  })));
  return classes.length;
}
