/**
 * The group's due work (ADR 0012). The scheduler names kinds `<module>.<name>` without underscores,
 * so the classification review due kind is `people.classificationReviewDue`.
 *
 * It is due on the next review date a concluded Classification Review recorded, or on the first day
 * of a contractor's or an external worker's engagement when none was recorded yet. When it runs and
 * the relationship is still in force and still has no later review, the fact is recorded. The same
 * condition is computed at read time by the worklist "Classification Reviews due", so a stalled
 * tick still shows it; the handler re-reads state and is idempotent.
 */
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import type { CommandContext } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { type DueWork, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { LocalDate, type TimeZone } from '../../../../kernel/time';
import { relationshipKind } from '../core/kinds';
import { findRelationship } from '../core/rows';
import { reviewDue } from './domain/classification';
import { latestReview } from './review-rows';

export const classificationReviewDueWork = defineWorkKind('people.classificationReviewDue', z.object({ relationshipId: Id.schema, due: LocalDate.schema }));

const key = (relationshipId: Id) => `classification-review-due:${relationshipId}`;

/** Schedules (or moves) the review reminder of a relationship to a date in its Legal Entity's zone. */
export async function watchReview(ctx: CommandContext, input: { relationshipId: Id; due: LocalDate; timeZone: TimeZone }): Promise<void> {
  await schedule(ctx, classificationReviewDueWork, {
    subject: { kind: relationshipKind, id: input.relationshipId },
    key: key(input.relationshipId),
    due: { date: input.due, timeZone: input.timeZone },
    payload: { relationshipId: input.relationshipId, due: input.due },
  });
}

export async function onClassificationReviewDue(ctx: CommandContext, work: DueWork<{ relationshipId: Id; due: LocalDate }>): Promise<void> {
  const row = await findRelationship(ctx, work.payload.relationshipId).catch(() => null);
  if (!row || row.recordState !== 'confirmed') return;
  if (row.endDate !== null && LocalDate.compare(row.endDate, work.payload.due) < 0) return;
  const latest = await latestReview(ctx, row.id);
  if (!reviewDue(latest, work.payload.due, 0)) return;
  await recordAuditEvent(ctx, {
    action: 'people.classification_review.due',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
  });
}
