/**
 * What the `reviews` group registers at boot, called from its composition part: the subject kinds
 * of its records and the handler of its due work. The Request Type, the authority kind, the
 * population kind and the reactions to the people area's events are registered by the composition
 * part itself (`server/composition/compensation/reviews.ts`), which may import other areas.
 */
import { sql } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import { subjectKinds } from '../../../kernel/ids';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { REVIEW_ASSIGNMENT, packageKind, participantKind, payReviewRequestKind, reviewKind, sheetKind } from './kinds';
import { onReleaseDue } from './landing';
import { compensationReviewBudgetUnit, compensationReviewParticipant } from './schema';
import { releaseDueWork } from './work';

export function registerCompensationReviews(): void {
  for (const kind of [reviewKind, participantKind, packageKind, sheetKind, payReviewRequestKind]) subjectKinds.register(kind, 'compensation');
  registerWorkHandler(releaseDueWork, async (ctx, work) => onReleaseDue(ctx, work.payload.reviewId));
}

/**
 * The population kind `compensation.review_assignment` (`{ reviewId, plannerId }`, ADR 0061): the
 * rows of the review in the budget units the planner plans and every unit below them, never the
 * planner's own; read at the moment of each read, so a reassignment moves rows without touching
 * the Grants. Person id, then relationship id.
 */
export const reviewAssignment = {
  code: REVIEW_ASSIGNMENT,
  members: (ctx: OperationContext, ref: Readonly<Record<string, string>>) => {
    const unit = compensationReviewBudgetUnit;
    const row = compensationReviewParticipant;
    const reviewId = ref.reviewId ?? null;
    const plannerId = ref.plannerId ?? null;
    return sql`with recursive "compensation_owned"("id") as (
        select ${unit.id} from ${unit}
        where ${unit.organizationId} = ${ctx.organization.id}
          and ${unit.reviewId} = ${reviewId}::uuid
          and ${unit.plannerPersonId} = ${plannerId}::uuid
        union
        select "below"."id" from ${unit} as "below"
        join "compensation_owned" on "below"."parent_id" = "compensation_owned"."id"
        where "below"."organization_id" = ${ctx.organization.id}
      )
      select ${row.personId}, ${row.relationshipId} from ${row}
      where ${row.organizationId} = ${ctx.organization.id}
        and ${row.reviewId} = ${reviewId}::uuid
        and ${row.state} = 'included'
        and ${row.personId} <> ${plannerId}::uuid
        and ${row.budgetUnitId} in (select "id" from "compensation_owned")`;
  },
};
