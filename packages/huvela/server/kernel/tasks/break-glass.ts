/**
 * The review of a break-glass (ADR 0008): when the access module publishes
 * `access.breakGlass.opened.v1`, a one-Task Checklist asks its reviewers (the users holding, now,
 * an administrator or privacy officer Grant, never the user who opened it; `breakGlassReview`) to
 * confirm they reviewed why the access was opened. The notifications module already tells them;
 * this is the work that waits until someone does it.
 *
 * The Checklist's subject is the Grant and it has no Person anchor, so only its owners see it. The
 * template is published from code (publishing it again changes nothing); the handler is idempotent:
 * a Grant already under review is left alone.
 */
import { and, eq } from 'drizzle-orm';
import { breakGlassReview } from '../access';
import type { CommandContext } from '../http';
import type { Id, SubjectRef } from '../ids';
import { Instant, TimeZone } from '../time';
import { instantiateChecklist } from './checklists';
import type { TaskTemplateDefinition } from './domain/checklist';
import { taskList } from './schema';
import { publishTemplateVersion } from './templates';

export const BREAK_GLASS_TEMPLATE = 'tasks.break_glass_review';

const definition: TaskTemplateDefinition = {
  items: [
    {
      key: 'review',
      title: 'Review the break-glass access',
      titleKey: 'huvela.tasks.builtin.break_glass_review.review',
      description: 'Check why the access was opened and whether it was needed. The notice you received names who opened it and until when.',
      owner: { kind: 'participant', role: 'reviewers' },
      due: { kind: 'relative', amount: 2, unit: 'calendar_days', direction: 'after' },
      evidence: { kind: 'confirmation' },
    },
  ],
  fallback: { kind: 'participant', role: 'reviewers' },
};

export async function onBreakGlassOpened(ctx: CommandContext, event: { occurredAt: Instant; subject: SubjectRef; data: { grantId: Id } }): Promise<void> {
  const review = await breakGlassReview(ctx, event.data.grantId);
  if (!review || review.reviewerUserIds.length === 0) return;
  const kind = event.subject.kind;
  const [existing] = await ctx.tx.select({ id: taskList.id }).from(taskList)
    .where(and(eq(taskList.organizationId, ctx.organization.id), eq(taskList.subjectKind, kind), eq(taskList.subjectId, event.data.grantId), eq(taskList.templateKey, BREAK_GLASS_TEMPLATE)));
  if (existing) return;
  const version = await publishTemplateVersion(ctx, {
    key: BREAK_GLASS_TEMPLATE,
    name: 'Break-glass review',
    nameKey: 'huvela.tasks.builtin.break_glass_review.name',
    definition,
  });
  await instantiateChecklist(ctx, {
    templateVersionId: version.id,
    anchor: Instant.inZone(event.occurredAt, TimeZone.utc).date,
    subject: { kind, id: event.data.grantId },
    participants: { reviewers: review.reviewerUserIds.map(userId => ({ personId: null, userId })) },
  });
}
