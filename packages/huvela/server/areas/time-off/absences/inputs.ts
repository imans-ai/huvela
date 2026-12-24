/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: types, dates, overlap and access are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../kernel/time';
import { DAY_PARTS, OCCURRENCE_REF_KINDS } from './schema';

const stretch = {
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema.nullish(),
  dayPart: z.enum(DAY_PARTS).optional(),
  startTime: LocalTime.schema.nullish(),
  endTime: LocalTime.schema.nullish(),
};

const note = z.string().trim().max(2000).nullish();
const token = z.string().max(64).nullish();
/** An opaque Occurrence Reference: its kind and id, never resolved. */
const occurrenceRef = z.object({ kind: z.enum(OCCURRENCE_REF_KINDS), id: Id.schema }).nullish();

export const recordInput = z.object({
  relationshipId: Id.schema,
  typeCode: z.string().trim().min(1).max(64),
  ...stretch,
  expectedEnd: LocalDate.schema.nullish(),
  expectedEndEstimated: z.boolean().optional(),
  note,
  employerPaidDaysUsed: z.number().int().min(0).max(15).optional(),
  occurrenceRef,
  collision: z.object({ resolution: z.literal('interrupt'), reason: z.string().trim().min(1).max(500) }).nullish(),
  previewToken: token,
});

export const changeInput = z.object({
  absenceId: Id.schema,
  endsOn: LocalDate.schema.nullish(),
  expectedEnd: LocalDate.schema.nullish(),
  expectedEndEstimated: z.boolean().optional(),
  actualReturnOn: LocalDate.schema.nullish(),
  note,
  occurrenceRef,
  previewToken: token,
});

export const interruptInput = z.object({
  absenceId: Id.schema,
  on: LocalDate.schema,
  cause: z.string().trim().min(1).max(500),
  reason: z.string().trim().max(500).nullish(),
  previewToken: token,
});

export const correctInput = z.object({
  absenceId: Id.schema,
  typeCode: z.string().trim().min(1).max(64).optional(),
  startsOn: LocalDate.schema.optional(),
  endsOn: LocalDate.schema.nullish(),
  dayPart: z.enum(DAY_PARTS).optional(),
  startTime: LocalTime.schema.nullish(),
  endTime: LocalTime.schema.nullish(),
  reason: z.string().trim().min(1).max(500),
  previewToken: token,
});

export const cancelInput = z.object({
  absenceId: Id.schema,
  reason: z.string().trim().min(1).max(500),
  previewToken: token,
});

export const previewInput = z.discriminatedUnion('action', [
  recordInput.extend({ action: z.literal('record') }),
  changeInput.extend({ action: z.literal('change') }),
  interruptInput.extend({ action: z.literal('interrupt') }),
  correctInput.extend({ action: z.literal('correct') }),
  cancelInput.extend({ action: z.literal('cancel') }),
]);

export const listQuery = z.object({
  legalEntityId: Id.schema.nullish(),
  personId: Id.schema.nullish(),
  state: z.enum(['live', 'reported', 'cancelled', 'all']).nullish(),
  from: LocalDate.schema.nullish(),
  to: LocalDate.schema.nullish(),
  when: z.enum(['current', 'upcoming', 'past']).nullish(),
  limit: z.coerce.number().int().min(1).max(500).nullish(),
});

export const absenceRef = z.object({ absenceId: Id.schema });

export const personRef = z.object({ personId: Id.schema });
