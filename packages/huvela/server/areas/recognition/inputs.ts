/**
 * The shapes the `recognition` routes accept, as zod schemas. Shape only: lengths, limits and who
 * may act are checked by the module, which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';
import { ANNIVERSARY_DISPLAYS, CELEBRATION_SCOPES, PREFERENCES, REPORT_REASONS, REQUESTED_AUDIENCES } from './domain/model';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');

export const wallQuery = z.object({
  valueCode: z.string().max(64).optional(),
  from: LocalDate.schema.optional(),
  to: LocalDate.schema.optional(),
  unitId: Id.schema.optional(),
  establishmentId: Id.schema.optional(),
  involvingMe: flag,
  cursor: z.string().max(200).optional(),
});

export const emptyQuery = z.object({});

export const recogniseInput = z.object({
  recipientIds: z.array(Id.schema).max(20),
  valueCode: z.string().max(64).nullable().optional(),
  message: z.string().max(4000),
  audience: z.enum(REQUESTED_AUDIENCES),
});

export const idInput = z.object({ id: Id.schema });

export const answerInput = z.object({ id: Id.schema, allow: z.boolean() });

export const reportInput = z.object({ id: Id.schema, reason: z.enum(REPORT_REASONS), note: z.string().max(4000).nullable().optional() });

export const moderateInput = z.object({ id: Id.schema, decision: z.enum(['hide', 'keep']), reason: z.string().max(4000) });

export const preferenceInput = z.object({
  show: z.enum(PREFERENCES).nullable().optional(),
  anniversary: z.enum(ANNIVERSARY_DISPLAYS).optional(),
});

export const settingsInput = z.object({
  wallOn: z.boolean(),
  defaultPreference: z.enum(PREFERENCES),
  allowance: z.number().int(),
  celebrationScope: z.enum(CELEBRATION_SCOPES),
});

export const celebrationsQuery = z.object({ from: LocalDate.schema, to: LocalDate.schema });
