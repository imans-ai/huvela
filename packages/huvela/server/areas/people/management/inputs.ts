/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: dates, targets and traits are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const appointHeadInput = z.object({
  unitId: Id.schema,
  relationshipId: Id.schema,
  from: LocalDate.schema,
  until: LocalDate.schema.nullish(),
});

export const appointActingInput = z.object({
  unitId: Id.schema.nullish(),
  coveredRelationshipId: Id.schema.nullish(),
  relationshipId: Id.schema,
  from: LocalDate.schema,
  until: LocalDate.schema,
});

export const endAppointmentInput = z.object({
  appointmentId: Id.schema,
  lastDay: LocalDate.schema,
  reason: z.string().trim().max(500).nullish(),
});

export const previewInput = z.discriminatedUnion('action', [
  appointHeadInput.extend({ action: z.literal('head') }),
  appointActingInput.extend({ action: z.literal('acting') }),
  endAppointmentInput.extend({ action: z.literal('end') }),
]);

export const teamMemberQuery = z.object({ relationshipId: Id.schema });

export const unitManagementQuery = z.object({
  unitId: Id.schema,
  on: LocalDate.schema.optional(),
});

export const emptyQuery = z.object({});
