/**
 * The events of the `cycles` group: ids and counts only, never a rating or a text. Holding an event
 * grants nothing.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

/** A cycle was launched with this many reviews. */
export const cycleLaunched = defineEventType('performance.cycle.launched.v1', z.object({
  cycleId: Id.schema,
  reviews: z.number().int().min(0),
}));
