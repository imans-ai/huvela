/**
 * The onboarding group's due work (ADR 0012), named camelCase without underscores. Each condition
 * is also computed when read, so a stalled tick still shows it; the handlers re-read state and are
 * idempotent.
 *
 * - `journeys.checkInDue`: on a Check-in's milestone day; publishes the milestone event once.
 * - `journeys.trialReviewDue`: the lead time before a trial term ends; opens its Trial Review.
 * - `journeys.trialReviewEscalation`: three days before the end, HR is escalated when nothing was
 *   decided; the day after the end, an undecided review is `lapsed`.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';
import { LocalDate } from '../../../kernel/time';

export const checkInDueWork = defineWorkKind('journeys.checkInDue', z.object({ checkInId: Id.schema }));
export const trialReviewDueWork = defineWorkKind('journeys.trialReviewDue', z.object({ relationshipId: Id.schema, termEnd: LocalDate.schema }));
export const trialReviewEscalationWork = defineWorkKind('journeys.trialReviewEscalation', z.object({ trialReviewId: Id.schema }));
