/** The shapes the Blackout Period routes accept, as zod schemas. Shape only: the rules are the commands'. */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { ABSENCE_CATEGORIES } from '../../types/ports';
import { BLACKOUT_EFFECTS, BLACKOUT_SCOPES } from './schema';

export const saveInput = z.object({
  id: Id.schema.nullish(),
  legalEntityId: Id.schema,
  scopeKind: z.enum(BLACKOUT_SCOPES),
  scopeId: Id.schema.nullish(),
  name: z.string().trim().min(1).max(120),
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
  effect: z.enum(BLACKOUT_EFFECTS),
  categories: z.array(z.enum(ABSENCE_CATEGORIES)).max(ABSENCE_CATEGORIES.length).optional(),
  typeCodes: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  exceptions: z.array(Id.schema).max(200).optional(),
});

export const blackoutRef = z.object({ id: Id.schema });

export const listQuery = z.object({
  legalEntityId: Id.schema.nullish(),
  from: LocalDate.schema.nullish(),
  to: LocalDate.schema.nullish(),
  includeEnded: z.preprocess(value => value === true || value === 'true', z.boolean()).optional(),
});
