/**
 * The events the engine group publishes: a Journey opened (released, never while it is `proposed`),
 * completed and cancelled, with its kind, relationship and trigger. Data holds references and codes
 * only, never a note or a reason; climate's journey Series trigger on them.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { JOURNEY_KINDS, TRIGGER_KINDS } from './domain/model';

const journeyData = {
  journeyId: Id.schema,
  kind: z.enum(JOURNEY_KINDS),
  relationshipId: Id.schema,
  triggerKind: z.enum(TRIGGER_KINDS),
  triggerRef: z.string(),
};

/** A Journey is open: released, or opened without being proposed. */
export const journeyOpened = defineEventType('journeys.journey.opened.v1', z.object(journeyData));

/** Every Task of an open Journey is done, waived or cancelled. */
export const journeyCompleted = defineEventType('journeys.journey.completed.v1', z.object(journeyData));

/** A Journey was cancelled and its reversal list is closed. */
export const journeyCancelled = defineEventType('journeys.journey.cancelled.v1', z.object(journeyData));
