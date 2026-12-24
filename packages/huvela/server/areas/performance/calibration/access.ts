import { sql } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { performanceReview } from '../cycles/schema';
import { notFound, requirePermission } from '../templates/common';
import type { Review } from './decisions';
import { performanceCalibrationSession as session } from './schema';

export const PERFORMANCE_CALIBRATE = 'huvela.performance.calibrate';
export const TALENT_READ = 'huvela.talent.read';
export const CALIBRATION_RULE = 'performance.calibration_participant';
export const calibrationKind = defineSubjectKind('performance_calibration_session');

export const reviewSubject = { person: performanceReview.personId, relationship: performanceReview.relationshipId, legalEntity: performanceReview.legalEntityId, record: performanceReview.id };

export function calibrationMembers(ctx: OperationContext, personId: Id) {
  return sql`select ${performanceReview.id}, 'calibration_participant', null::date, null::date
    from ${performanceReview}
    where ${performanceReview.organizationId} = ${ctx.organization.id} and ${performanceReview.personId} <> ${personId}
      and ${performanceReview.state} = 'calibrating'
      and exists (select 1 from ${session} where ${session.organizationId} = ${ctx.organization.id}
        and ${session.state} = 'open' and ${session.participants} ? ${personId} and ${session.reviewIds} ? ${performanceReview.id}::text)`;
}

export async function authorizeCalibration(ctx: CommandContext, review: Review) {
  requirePermission(ctx, PERFORMANCE_CALIBRATE);
  if (await linkedPersonOf(ctx) === review.personId) throw notFound('performance_review');
  await authorize(ctx, { capability: PERFORMANCE_CALIBRATE, subject: { personId: review.personId, relationshipId: review.relationshipId, legalEntityId: review.legalEntityId }, classes: ['performance'] });
}
