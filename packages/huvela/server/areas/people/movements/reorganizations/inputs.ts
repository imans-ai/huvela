/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: units, dates, people and values are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { REORGANIZATION_STATES } from './domain/states';

const name = z.string().max(200);

export const operationInput = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('create'),
    ref: z.string().trim().min(1).max(40),
    newId: Id.schema.nullish(),
    name,
    typeCode: z.string().trim().min(1).max(64),
    parentId: Id.schema.nullish(),
    parentRef: z.string().trim().min(1).max(40).optional(),
    defaultCostCentreId: Id.schema.nullish(),
    legalEntityId: Id.schema.nullish(),
  }),
  z.object({ op: z.literal('rename'), unitId: Id.schema, name }),
  z.object({ op: z.literal('move'), unitId: Id.schema, parentId: Id.schema.nullish(), parentRef: z.string().trim().min(1).max(40).optional() }),
  z.object({ op: z.literal('close'), unitId: Id.schema }),
]);

export const moveInput = z.object({
  relationshipId: Id.schema,
  changes: z.record(z.string().max(40), z.unknown()),
});

export const appointmentInput = z.object({
  unitId: Id.schema,
  relationshipId: Id.schema,
});

export const planInput = z.object({
  name,
  effectiveDate: LocalDate.schema,
  operations: z.array(operationInput).max(200),
  moves: z.array(moveInput).max(1000).optional(),
  appointments: z.array(appointmentInput).max(200).optional(),
  unitMoves: z.array(z.object({ fromUnitId: Id.schema, toUnitId: Id.schema })).max(100).optional(),
  note: z.string().max(2000).nullish(),
});

export const changeInput = planInput.extend({ reorganizationId: Id.schema });

export const planRef = z.object({ reorganizationId: Id.schema });

export const reasonInput = z.object({
  reorganizationId: Id.schema,
  reason: z.string().max(500),
});

export const listQuery = z.object({ state: z.enum(REORGANIZATION_STATES).nullish() });
