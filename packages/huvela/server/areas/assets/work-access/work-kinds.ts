/**
 * The group's due work (ADR 0012). Each condition is also computed when read (removals past their
 * instant, reviews due and overdue), so a stalled tick still shows it; the screens say the hourly
 * tick is the precision.
 *
 * - `assets.removalDue`: at the instant a removal was requested for; asks the provider and tells
 *   the Custodians.
 * - `assets.accessReviewDue`: at the resource's interval after activation; opens an Access Review.
 * - `assets.accessReviewEscalation`: fourteen days after a review fell due unanswered; tells the
 *   Custodians. Silence never removes access.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';

export const removalDueWork = defineWorkKind('assets.removalDue', z.object({ accessId: Id.schema }));
export const accessReviewDueWork = defineWorkKind('assets.accessReviewDue', z.object({ accessId: Id.schema }));
export const accessReviewEscalationWork = defineWorkKind('assets.accessReviewEscalation', z.object({ reviewId: Id.schema }));
