/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * pack's part and the Establishment are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

const part = z.record(z.string(), z.union([z.string().max(200), z.boolean(), z.number()]));

export const settingsQuery = z.object({ legalEntityId: Id.schema, date: LocalDate.schema.optional() });

export const settingsInput = z.object({
  legalEntityId: Id.schema,
  establishmentId: Id.schema.nullish(),
  from: LocalDate.schema,
  packData: part,
  reason: z.string().trim().max(1000).nullish(),
});

export const allocationsQuery = z.object({ legalEntityId: Id.schema });

export const allocationInput = z.object({
  id: Id.schema.nullish(),
  legalEntityId: Id.schema,
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
  kind: z.string().trim().max(10).nullish(),
  establishmentId: Id.schema.nullish(),
  isDefault: z.boolean().nullish(),
  activeFrom: LocalDate.schema,
  activeUntil: LocalDate.schema.nullish(),
  packData: part.nullish(),
});

export const overrideInput = z.object({
  relationshipId: Id.schema,
  allocationId: Id.schema.nullable(),
  from: LocalDate.schema,
  reason: z.string().trim().min(1).max(1000),
});
