/** What an audit event's content hash covers: every column but `created_at` and the hash itself. */
import { canonicalJson } from './domain/records';
import { sha256Hex } from './hash';
import type { auditEvent } from './schema';

/** The chain source of audit events. */
export const AUDIT_EVENT_SOURCE = 'audit.event';

type AuditEventContent = Omit<typeof auditEvent.$inferSelect, 'createdAt' | 'contentHash'>;

export function auditEventContentHash(row: AuditEventContent): string {
  return sha256Hex(canonicalJson({
    id: row.id,
    organizationId: row.organizationId,
    occurredAt: row.occurredAt,
    actorKind: row.actorKind,
    actorId: row.actorId,
    actsAsUserId: row.actsAsUserId ?? null,
    actorLabel: row.actorLabel ?? null,
    action: row.action,
    subjectKind: row.subjectKind,
    subjectId: row.subjectId,
    legalEntityId: row.legalEntityId ?? null,
    personId: row.personId ?? null,
    employmentRelationshipId: row.employmentRelationshipId ?? null,
    reason: row.reason ?? null,
    operation: row.operation,
    correlationId: row.correlationId,
    changes: row.changes,
  }));
}
