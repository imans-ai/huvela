/**
 * Deleting a draft that was never submitted: HR may delete a draft relationship within 30 days of
 * its creation when nothing references it. The one deletion outside the `privacy` kernel's
 * disposal, because a draft never became a record.
 *
 * A draft qualifies while it is still `draft`, every Movement of it is a `draft` (never submitted
 * to an Approval Route), it was created no more than 30 days ago and no row of the schema refers to
 * it. The draft and its draft Movements are deleted in a savepoint; a foreign key that still points
 * at them turns the deletion into the refusal `draft_referenced`. The Person stays: a Person has no
 * draft state, and their record follows the retention rules of the rest of this group.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { defineCommand } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { authorizeAboutRelationship } from '../../relationships/core/access';
import { relationshipKind } from '../../relationships/core/kinds';
import { movementsOf } from '../../relationships/core/movements';
import { findRelationship } from '../../relationships/core/rows';
import { peopleMovement, peopleRelationship } from '../../relationships/core/schema';
import { stopWatchingStart } from '../../relationships/core/work';
import { DRAFT_DELETION_DAYS, draftDeletable } from './domain/drafts';
import { refuse } from './errors';

export interface DeleteDraftInput {
  readonly relationshipId: Id;
  readonly reason: string;
}

const isForeignKeyViolation = (error: unknown): boolean => {
  const found = error as { code?: string; cause?: { code?: string } } | null;
  return found?.code === '23503' || found?.cause?.code === '23503';
};

/**
 * Deletes a draft relationship never submitted, within 30 days of its creation, with a reason. Send
 * the relationship's version. Refused (`domain_rule_violated`) with `not_a_draft`,
 * `draft_submitted`, `draft_too_old` or `draft_referenced`; a missing reason is `invalid_input`
 * (`deletion_reason_required`).
 */
export const deleteDraftRelationship = defineCommand('people.deleteDraftRelationship', async (ctx, input: DeleteDraftInput): Promise<{ readonly relationshipId: Id; readonly deleted: true }> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'deletion_reason_required', ['reason']);
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: row, classes: ['employment'] });
  ctx.expectVersion(row.version);
  const movements = await movementsOf(ctx, row.id);
  const verdict = draftDeletable({
    recordState: row.recordState,
    movementStates: movements.map(movement => movement.state),
    createdAt: row.createdAt,
    now: ctx.clock.now(),
  });
  if (verdict !== 'deletable') throw refuse('domain_rule_violated', verdict, null, verdict === 'draft_too_old' ? { days: DRAFT_DELETION_DAYS } : {});

  const of = ctx.organization.id;
  try {
    await ctx.tx.transaction(async (savepoint) => {
      await savepoint.delete(peopleMovement).where(and(eq(peopleMovement.organizationId, of), eq(peopleMovement.relationshipId, row.id)));
      await savepoint.delete(peopleRelationship).where(and(eq(peopleRelationship.organizationId, of), eq(peopleRelationship.id, row.id)));
    });
  }
  catch (error) {
    if (isForeignKeyViolation(error)) throw refuse('domain_rule_violated', 'draft_referenced');
    throw error;
  }
  await stopWatchingStart(ctx, row.id);
  await recordAuditEvent(ctx, {
    action: 'people.relationship.draft_deleted',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    reason,
  });
  return { relationshipId: row.id, deleted: true };
});
