/**
 * Who reaches a review, and in which role (ADR 0104). Internal to the
 * area; the area never decides access itself, it asks the access module and then projects by role
 * (`domain/projection.ts`).
 *
 * - `huvela.performance.participate` is everyone's: the self rule reads and writes one's own review
 *   (with `performance` released on it), the reporting-line rule a current report's (`performance`
 *   released too), and the Involvement Rule `performance.reviewing_manager` reaches the reviews an
 *   actor conducts while the role lasts: from launch until the review is released and its contest
 *   window has passed, or until it is cancelled or interrupted. Registered from the composition
 *   file.
 * - `huvela.performance.view` and `.manage` work through Grants only (HR).
 * - `readReview` reads one review under the first rule that reaches it, in the order reviewee,
 *   Reviewing Manager, HR, line manager, and says the role. Anyone else gets `not_found`.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, eq, sql } from 'drizzle-orm';
import { type RowAllowedBy, authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { TimeZone, today } from '../../../kernel/time';
import { performanceCycle, performanceReview } from '../cycles/schema';
import { PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, notFound, raterKind, reviewKind } from '../templates/common';
import { performanceTemplateVersion } from '../templates/schema';
import type { ReviewRole } from './domain/projection';
import { performanceReviewRater } from './schema';

/** Days after release during which the Reviewing Manager keeps the role: the default contest window. */
export const CONTEST_WINDOW_DAYS = 15;

/** The classes the Reviewing Manager reads through the Involvement Rule. */
export const REVIEWING_MANAGER_CLASSES = ['directory', 'employment', 'performance', 'talent'] as const;

export function raterMembers(ctx: OperationContext, actorPersonId: Id): SQL {
  return sql`select ${performanceReviewRater.id}, 'rater', null::date, null::date
    from ${performanceReviewRater}
    where ${performanceReviewRater.organizationId} = ${ctx.organization.id}
      and ${performanceReviewRater.personId} = ${actorPersonId}
      and ${performanceReviewRater.relation} in ('peer', 'report', 'other')
      and ${performanceReviewRater.state} not in ('proposed', 'not_included')`;
}

export async function readOwnAnonymousRater(ctx: OperationContext, row: typeof performanceReviewRater.$inferSelect): Promise<void> {
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_PARTICIPATE,
    subjectKind: raterKind,
    subject: { record: performanceReviewRater.id, person: performanceReviewRater.personId },
    tables: [performanceReviewRater],
    fields: { state: ['performance'] },
    query: ({ where, select }) => ctx.tx.select({ id: performanceReviewRater.id, state: performanceReviewRater.state, ...select })
      .from(performanceReviewRater).where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), eq(performanceReviewRater.id, row.id), where)),
  });
  if (!rows[0]?.state) throw notFound('performance_rater');
}

/**
 * The memberships of the Involvement Rule `performance.reviewing_manager`: the reviews the actor
 * conducts, from launch until the first day after the contest window, or until cancellation.
 */
export function reviewingManagerMembers(ctx: OperationContext, actorPersonId: Id): SQL {
  return sql`select ${performanceReview.id}, 'reviewing_manager', null::date,
      case
        when ${performanceReview.state} in ('cancelled', 'interrupted') then (${performanceReview.updatedAt} at time zone 'UTC')::date
        when ${performanceReview.releasedAt} is not null then (${performanceReview.releasedAt} at time zone ${performanceCycle.timeZone})::date
          + coalesce((${performanceTemplateVersion.definition}->>'contestWindowDays')::int,
            (coalesce(${performanceReview.schedule}, ${performanceCycle.schedule})->>'contestDays')::int, ${CONTEST_WINDOW_DAYS}::int) + 1
        else null::date
      end
    from ${performanceReview}
    join ${performanceCycle} on ${performanceCycle.organizationId} = ${performanceReview.organizationId} and ${performanceCycle.id} = ${performanceReview.cycleId}
    join ${performanceTemplateVersion} on ${performanceTemplateVersion.organizationId} = ${performanceReview.organizationId}
      and ${performanceTemplateVersion.id} = coalesce(${performanceReview.templateVersionId}, ${performanceCycle.templateVersionId})
    where ${performanceReview.organizationId} = ${ctx.organization.id} and ${performanceReview.reviewingManagerPersonId} = ${actorPersonId}`;
}

type ReviewRow = typeof performanceReview.$inferSelect;

export interface ReachedReview {
  readonly row: ReviewRow;
  readonly role: ReviewRole;
  /** The actor's Person, when linked. */
  readonly actorPersonId: Id | null;
  readonly allowedBy: RowAllowedBy;
}

const subject = {
  person: performanceReview.personId,
  relationship: performanceReview.relationshipId,
  legalEntity: performanceReview.legalEntityId,
  record: performanceReview.id,
};

/** The review's row under one capability, if a rule reaches it with `performance`. */
async function readUnder(ctx: OperationContext, capability: PermissionCode, reviewId: Id) {
  if (!ctx.can(capability)) return null;
  const rows = await readWithAccess(ctx, {
    capability,
    subjectKind: reviewKind,
    subject,
    tables: [performanceReview],
    query: async ({ where, select }) => {
      const found = await ctx.tx.select({ row: performanceReview, ...select }).from(performanceReview)
        .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, reviewId), where));
      return found.map(entry => ({ id: entry.row.id, row: entry.row, accessRules: entry.accessRules, accessPersonId: entry.accessPersonId }));
    },
    fields: { row: ['performance', 'employment'] },
  });
  const [first] = rows;
  return first?.row ? { row: first.row, allowedBy: first.allowedBy } : null;
}

/**
 * One review and the actor's role on it; `not_found` for a review no rule reaches (its existence is
 * not revealed).
 */
export async function readReview(ctx: OperationContext, reviewId: Id): Promise<ReachedReview> {
  const actorPersonId = await linkedPersonOf(ctx);
  const participant = await readUnder(ctx, PERFORMANCE_PARTICIPATE, reviewId);
  if (participant && participant.allowedBy.rule !== 'break_glass') {
    if (actorPersonId !== null && participant.row.personId === actorPersonId && participant.allowedBy.rule === 'self') return { ...participant, role: 'reviewee', actorPersonId };
    if (actorPersonId !== null && participant.row.reviewingManagerPersonId === actorPersonId && ['involvement', 'reporting_line'].includes(participant.allowedBy.rule)) return { ...participant, role: 'reviewing_manager', actorPersonId };
  }
  const hr = await readUnder(ctx, PERFORMANCE_VIEW, reviewId);
  if (hr && hr.allowedBy.rule !== 'break_glass') return { ...hr, role: 'hr', actorPersonId };
  const summary = hr ?? participant;
  if (summary?.allowedBy.rule === 'break_glass' && summary.row.state === 'released') return { ...summary, role: 'line_manager', actorPersonId };
  if (participant?.allowedBy.rule === 'reporting_line') return { ...participant, role: await isDirectManager(ctx, participant.row, actorPersonId) ? 'line_manager' : 'upper_manager', actorPersonId };
  throw notFound('performance_review');
}

/** Whether the actor is the reviewee's line manager today, not a manager higher up the line. */
async function isDirectManager(ctx: OperationContext, row: ReviewRow, actorPersonId: Id | null): Promise<boolean> {
  if (actorPersonId === null) return false;
  const found = await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on: today(ctx.clock, TimeZone.utc) });
  if (!found.relationshipId) return false;
  return (await people(ctx).employment(ctx, { relationshipId: found.relationshipId }))?.personId === actorPersonId;
}

/** The review locked for a write, after `readReview` decided the actor may reach it. */
export async function lockReview(ctx: CommandContext, reviewId: Id): Promise<ReviewRow> {
  const [row] = await ctx.tx.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, reviewId)))
    .for('update');
  if (!row) throw notFound('performance_review');
  return row;
}

const subjectOf = (row: ReviewRow) => ({ personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });

/** The self rule's check before the reviewee writes about their own review. */
export async function authorizeSelf(ctx: CommandContext, row: ReviewRow): Promise<void> {
  await authorize(ctx, { capability: PERFORMANCE_PARTICIPATE, subject: subjectOf(row), classes: ['performance'], selfOnly: true });
}

/** The Reviewing Manager's check: they manage the reviewee today (the reporting-line rule). */
export async function authorizeReviewingManager(ctx: CommandContext, row: ReviewRow): Promise<void> {
  await authorize(ctx, { capability: PERFORMANCE_PARTICIPATE, subject: subjectOf(row), classes: ['performance'] });
}

/** HR's check under `huvela.performance.manage` (a Grant; never about oneself). */
export async function authorizeHr(ctx: CommandContext, row: ReviewRow): Promise<void> {
  await authorize(ctx, { capability: PERFORMANCE_MANAGE, subject: subjectOf(row), classes: ['performance'] });
}
