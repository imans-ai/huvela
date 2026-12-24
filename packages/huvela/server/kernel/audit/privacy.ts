/**
 * The personal data the `audit` kernel module holds, as Processing Registry declarations (ADR
 * 0011: logs are personal data too). Read by the composition root.
 *
 * Audit events name the actor and the subject's Person and may keep values of non-sensitive
 * classes of a changed field; access-log entries name the actor and the Persons whose sensitive
 * data was read. The chain holds hashes and ids only and is not personal data.
 *
 * Retention: there is no single legal period for audit logs; they are kept while needed for
 * security, proof and related obligations, by a documented policy, and never erased during a
 * legal period of proof or a Legal Hold. The privacy kernel resolves the codes below.
 * Neither log has an erase handler: their rows leave only by disposal at the end of retention.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { DATA_CLASSES, type DataClass, type ProcessingDeclaration, SENSITIVE_DATA_CLASSES } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { accessLog, auditEvent } from './schema';

/** Values of any class that is not sensitive may appear in an audit event's changes. */
const NON_SENSITIVE: readonly DataClass[] = DATA_CLASSES.filter(item => !(SENSITIVE_DATA_CLASSES as readonly DataClass[]).includes(item));

async function auditEventsAbout(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    occurredAt: auditEvent.occurredAt,
    action: auditEvent.action,
    subjectKind: auditEvent.subjectKind,
    subjectId: auditEvent.subjectId,
    reason: auditEvent.reason,
    changes: auditEvent.changes,
  }).from(auditEvent)
    .where(and(eq(auditEvent.organizationId, ctx.organization.id), eq(auditEvent.personId, personId)))
    .orderBy(asc(auditEvent.occurredAt));
}

async function accessesTo(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    occurredAt: accessLog.occurredAt,
    actorKind: accessLog.actorKind,
    actorId: accessLog.actorId,
    entryPoint: accessLog.entryPoint,
    access: accessLog.access,
    dataClass: accessLog.dataClass,
  }).from(accessLog)
    .where(and(eq(accessLog.organizationId, ctx.organization.id), sql`${accessLog.personIds} @> ${JSON.stringify([personId])}::jsonb`))
    .orderBy(asc(accessLog.occurredAt));
}

export const privacy = [
  {
    activity: 'audit.events',
    purposeKey: 'huvela.audit.privacy.events',
    dataClasses: NON_SENSITIVE,
    tables: [auditEvent],
    legalBasis: 'legal_obligation',
    retention: 'audit.events',
    export: auditEventsAbout,
  },
  {
    activity: 'audit.access_log',
    purposeKey: 'huvela.audit.privacy.access_log',
    dataClasses: ['directory'],
    tables: [accessLog],
    legalBasis: 'legitimate_interest',
    retention: 'audit.access_log',
    export: accessesTo,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
