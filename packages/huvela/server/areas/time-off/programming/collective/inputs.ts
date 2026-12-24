/** The shapes the Collective Absence routes accept, as zod schemas. Shape only: the rules are the commands'. */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { COLLECTIVE_SCOPES, COLLECTIVE_STATES } from './schema';

const period = z.object({ startsOn: LocalDate.schema, endsOn: LocalDate.schema });

export const draftInput = z.object({
  id: Id.schema.nullish(),
  legalEntityId: Id.schema,
  scopeKind: z.enum(COLLECTIVE_SCOPES),
  scopeIds: z.array(Id.schema).max(100).optional(),
  name: z.string().trim().min(1).max(120),
  typeCode: z.string().trim().min(1).max(80),
  periods: z.array(period).min(1).max(3),
  note: z.string().trim().max(2000).nullish(),
});

export const collectiveRef = z.object({ id: Id.schema });

export const cancelInput = z.object({ id: Id.schema, reason: z.string().trim().min(1).max(500) });

export const listQuery = z.object({
  legalEntityId: Id.schema.nullish(),
  state: z.enum(COLLECTIVE_STATES).nullish(),
});
