/**
 * The shapes the onboarding routes accept, as zod schemas. Shape only: the entry point checks every
 * rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { SKIP_REASONS, TRIAL_OUTCOMES, TRIAL_REVIEW_STATES } from './domain/model';

const text = (max: number) => z.string().max(max).nullish();

export const nothing = z.object({});

export const byJourney = z.object({ journeyId: Id.schema });

export const saveBriefInput = z.object({
  journeyId: Id.schema,
  arrivalTime: text(5),
  timeZone: text(64),
  place: text(300),
  link: text(500),
  contactPersonId: Id.schema.nullish(),
  contactNote: text(300),
  whatToBring: text(1000),
  agenda: text(2000),
  support: text(1000),
});

export const chooseBuddyInput = z.object({ journeyId: Id.schema, personId: Id.schema });

export const holdCheckInInput = z.object({
  checkInId: Id.schema,
  notes: z.string().max(4000).nullable(),
  heldOn: LocalDate.schema.nullish(),
  attentionPoints: z.array(z.object({ topic: z.string().min(1).max(80), note: z.string().max(1000), followUpOn: LocalDate.schema.nullish() })).max(20).optional(),
});

export const skipCheckInInput = z.object({ checkInId: Id.schema, reason: z.enum(SKIP_REASONS), note: text(1000) });

export const recommendInput = z.object({
  trialReviewId: Id.schema,
  outcome: z.enum(TRIAL_OUTCOMES),
  extendTo: LocalDate.schema.nullish(),
  note: text(2000),
  resultVersionId: Id.schema.optional(),
});

export const trialReviewsQuery = z.object({ state: z.enum(TRIAL_REVIEW_STATES).optional() });
