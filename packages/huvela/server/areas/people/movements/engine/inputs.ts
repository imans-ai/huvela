/**
 * The shapes the Movement routes accept, as zod schemas (the screens mirror them). Shape only: the
 * type table, the fact groups' values, dates and reasons are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { MOVEMENT_STATES, MOVEMENT_TYPES } from '../../relationships/core/domain/movement-types';

const changes = z.record(z.string().max(40), z.unknown());

export const proposeInput = z.object({
  id: Id.schema.nullish(),
  relationshipId: Id.schema,
  type: z.enum(MOVEMENT_TYPES),
  effectiveDate: LocalDate.schema,
  reasonCode: z.string().trim().max(64).nullish(),
  changes,
});

export const movementRef = z.object({ movementId: Id.schema });

export const withdrawInput = z.object({
  movementId: Id.schema,
  reason: z.string().max(500).nullish(),
});

export const cancelInput = z.object({
  movementId: Id.schema,
  reason: z.string().max(500),
});

export const correctInput = z.object({
  movementId: Id.schema,
  changes,
  reasonCode: z.string().trim().max(64).nullish(),
  reason: z.string().max(500),
});

export const listQuery = z.object({
  state: z.enum(MOVEMENT_STATES).optional(),
  type: z.enum(MOVEMENT_TYPES).optional(),
  relationshipId: Id.schema.optional(),
  personId: Id.schema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const noInput = z.object({}).strict();

export const startQuery = z.object({
  relationshipId: Id.schema,
  type: z.enum(MOVEMENT_TYPES),
  effectiveDate: LocalDate.schema,
});
