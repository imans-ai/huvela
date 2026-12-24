/**
 * The events the onboarding group publishes (climate's onboarding Series trigger on them, with the
 * engine's `journeys.journey.opened.v1`). Data holds references, codes and dates only, never a note
 * or an attention point. Names are camelCase without underscores, so the log's
 * `journeys.trial_review.decided.v1` reads `journeys.trialReview.decided.v1`.
 *
 * - `journeys.onboarding.milestoneReached.v1`: an onboarding Journey reached a milestone day (7,
 *   30, 60, 90 days after the start), whether its Check-in was held or not.
 * - `journeys.checkIn.held.v1`: a Check-in was held.
 * - `journeys.trialReview.opened.v1`: a Trial Review opened before a trial term's end.
 * - `journeys.trialReview.decided.v1`: HR decided a Trial Review (`extend`, `keep` or `end`); the
 *   offboarding group opens the Offboarding Case of an `end`.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { TRIAL_OUTCOMES } from './domain/model';

export const milestoneReached = defineEventType('journeys.onboarding.milestoneReached.v1', z.object({
  journeyId: Id.schema,
  relationshipId: Id.schema,
  milestone: z.number().int(),
  on: LocalDate.schema,
}));

export const checkInHeld = defineEventType('journeys.checkIn.held.v1', z.object({
  journeyId: Id.schema,
  checkInId: Id.schema,
  relationshipId: Id.schema,
  milestone: z.number().int(),
  heldOn: LocalDate.schema,
}));

export const trialReviewOpened = defineEventType('journeys.trialReview.opened.v1', z.object({
  trialReviewId: Id.schema,
  relationshipId: Id.schema,
  termEnd: LocalDate.schema,
  sequence: z.number().int(),
}));

export const trialReviewDecided = defineEventType('journeys.trialReview.decided.v1', z.object({
  trialReviewId: Id.schema,
  relationshipId: Id.schema,
  termEnd: LocalDate.schema,
  outcome: z.enum(TRIAL_OUTCOMES),
  movementId: Id.schema.nullable(),
}));
