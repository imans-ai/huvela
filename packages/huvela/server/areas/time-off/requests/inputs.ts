/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * commands check every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../kernel/time';
import { DAY_PARTS } from '../entitlements/domain/units';

const period = z.object({
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
  dayPart: z.enum(DAY_PARTS),
  startTime: LocalTime.schema.nullish(),
  endTime: LocalTime.schema.nullish(),
});

export const empty = z.object({});

export const requestInput = z.object({
  relationshipId: Id.schema.nullish(),
  absenceTypeCode: z.string().trim().min(1).max(80),
  periods: z.array(period).min(1).max(10),
  note: z.string().trim().max(1000).nullish(),
});

export const draftInput = requestInput.extend({ submit: z.boolean().optional() });

export const updateInput = requestInput.extend({ requestId: Id.schema });

export const previewInput = requestInput.extend({ requestId: Id.schema.nullish() });

export const requestQuery = z.object({ requestId: Id.schema });

export const withdrawInput = z.object({ requestId: Id.schema, reason: z.string().trim().max(500).nullish() });

export const cancelInput = z.object({ requestId: Id.schema, reason: z.string().trim().min(1).max(500) });

export const teamQuery = z.object({ from: LocalDate.schema.nullish(), to: LocalDate.schema.nullish() });

export const coverageQuery = z.object({ relationshipId: Id.schema, from: LocalDate.schema, to: LocalDate.schema });
