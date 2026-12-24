/**
 * The event the group publishes when a batch's decision is recorded: references, the type and the
 * date, never a personal value. Each Movement of the batch also publishes its own
 * `people.movement.applied.v1` with the batch's id.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';
import { MOVEMENT_TYPES } from '../../relationships/core/domain/movement-types';

/** A Movement Batch was applied: every Movement of it at once, future-dated when the date is ahead. */
export const batchApplied = defineEventType('people.batch.applied.v1', z.object({
  batchId: Id.schema,
  type: z.enum(MOVEMENT_TYPES),
  effectiveDate: LocalDate.schema,
  movementIds: z.array(Id.schema),
  legalEntityIds: z.array(Id.schema),
  reorganizationId: Id.schema.nullable(),
}));
