/**
 * The shapes the calendar routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the commands check every rule.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { ORGANIZATION_DAY_KINDS } from './schema';

export const yearQuery = z.object({
  establishmentId: Id.schema.optional(),
  legalEntityId: Id.schema.optional(),
  year: z.coerce.number().int().min(1970).max(9999),
});

export const dayInput = z.object({
  legalEntityId: Id.schema.nullish(),
  establishmentId: Id.schema.nullish(),
  date: LocalDate.schema,
  kind: z.enum(ORGANIZATION_DAY_KINDS),
  label: z.string().trim().min(1).max(200),
  source: z.string().trim().max(300).nullish(),
});

export const dayRemoval = z.object({ id: Id.schema });
