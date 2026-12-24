/**
 * The area's subject rows: one per Employment Relationship it holds pay facts about, with the
 * Person and the Legal Entity the `people` area records for it. Written the first time a pay fact
 * is written; read by every query so that the access module can decide per relationship.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { recordAuditEvent } from '../../../kernel/audit';
import { facts, relationshipKind } from '../../people';
import { paySubject } from './schema';

export interface PaySubject {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/** The subject rows of some relationships, by relationship id. */
export async function subjectsOf(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<Map<Id, PaySubject>> {
  if (relationshipIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(paySubject)
    .where(and(eq(paySubject.organizationId, ctx.organization.id), inArray(paySubject.relationshipId, [...relationshipIds])));
  return new Map(rows.map(row => [row.relationshipId, { relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId }]));
}

/** The audit anchors of a pay fact about a relationship: its Person and Legal Entity, from the subject row (what a Timeline's `anchors` returns). */
export async function relationshipAnchors(ctx: OperationContext, relationshipId: Id): Promise<{ employmentRelationshipId: Id; personId?: Id; legalEntityId?: Id }> {
  const found = (await subjectsOf(ctx, [relationshipId])).get(relationshipId);
  return { employmentRelationshipId: relationshipId, ...(found ? { personId: found.personId, legalEntityId: found.legalEntityId } : {}) };
}

/**
 * The subject row of a relationship, created from the `people` area's record when missing (a draft
 * relationship counts: a hire writes its pay facts as it is confirmed), with its own audit event.
 */
export async function ensureSubject(ctx: CommandContext, relationshipId: Id, date: LocalDate): Promise<PaySubject> {
  const found = (await subjectsOf(ctx, [relationshipId])).get(relationshipId);
  if (found) return found;
  const view = await facts(ctx, { relationshipId, date, groups: [] });
  const subject: PaySubject = { relationshipId, personId: view.personId, legalEntityId: view.legalEntityId };
  const [created] = await ctx.tx.insert(paySubject).values({ organizationId: ctx.organization.id, ...subject }).onConflictDoNothing().returning({ id: paySubject.id });
  if (created) {
    await recordAuditEvent(ctx, {
      action: 'pay.subject.created',
      subject: { kind: relationshipKind, id: relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId, employmentRelationshipId: relationshipId },
      changes: [{ table: paySubject, id: created.id, fields: [paySubject.relationshipId, paySubject.personId, paySubject.legalEntityId] }],
    });
  }
  return subject;
}
