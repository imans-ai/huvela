/**
 * The events the group publishes, when the decision is recorded. Data holds references, dates and
 * codes only, never a personal value. There is no "took effect" event: an area that reacts on the
 * effective date schedules its own due work from these (ADR 0015).
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { defineEventType } from '../../../../kernel/outbox';
import { LocalDate } from '../../../../kernel/time';
import { MOVEMENT_TYPES, REASON_CLASSES } from './domain/movement-types';
import { RELATIONSHIP_KINDS } from './domain/traits';

/** A relationship was confirmed (a direct hire or an approved one). */
export const relationshipConfirmed = defineEventType('people.relationship.confirmed.v1', z.object({
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  kind: z.enum(RELATIONSHIP_KINDS),
  startDate: LocalDate.schema,
  transferredFrom: Id.schema.optional(),
}));

/**
 * A relationship that had not started was cancelled. `wasConfirmed` tells the pack's filing area
 * whether an admission may have been transmitted and needs its exclusion.
 */
export const relationshipCancelled = defineEventType('people.relationship.cancelled.v1', z.object({
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  startDate: LocalDate.schema,
  wasConfirmed: z.boolean(),
}));

/** A Movement was applied: its rows are written, future-dated when the effective date is ahead. */
export const movementApplied = defineEventType('people.movement.applied.v1', z.object({
  movementId: Id.schema,
  relationshipId: Id.schema,
  personId: Id.schema,
  legalEntityId: Id.schema,
  type: z.enum(MOVEMENT_TYPES),
  reasonClass: z.enum(REASON_CLASSES).nullable(),
  effectiveDate: LocalDate.schema,
  factGroups: z.array(z.string()),
  correctsMovementId: Id.schema.nullable(),
  batchId: Id.schema.nullable(),
  originArea: z.string().optional(),
}));
