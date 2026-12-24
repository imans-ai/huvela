/**
 * The shapes the group's routes accept, as zod schemas. Shape only: the rules are the commands'.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { CALCULATION_KINDS, CHANGE_CHANNELS, ELEMENT_KINDS, INPUT_UNITS, RECURRENCES } from './domain/elements';

export const elementList = z.object({
  legalEntityId: Id.schema.optional(),
  date: LocalDate.schema.optional(),
  includeArchived: z.coerce.boolean().optional(),
});

export const elementRef = z.object({ id: Id.schema });

export const elementInput = z.object({
  id: Id.schema.nullish(),
  code: z.string().trim().min(2).max(49),
  names: z.record(z.string(), z.string().max(120)),
  kind: z.enum(ELEMENT_KINDS),
  inputUnit: z.enum(INPUT_UNITS),
  calculationKinds: z.array(z.enum(CALCULATION_KINDS)).max(4),
  recurrence: z.enum(RECURRENCES),
  changeChannel: z.enum(CHANGE_CHANNELS),
  fixedPay: z.boolean(),
  archived: z.boolean().nullish(),
});

export const elementChange = elementInput.extend({ elementId: Id.schema }).transform(({ elementId, ...rest }) => ({ ...rest, id: elementId }));

export const starterInput = z.object({
  legalEntityId: Id.schema,
  from: LocalDate.schema.nullish(),
});

export const classificationInput = z.object({
  elementId: Id.schema,
  legalEntityId: Id.schema,
  validFrom: LocalDate.schema,
  active: z.boolean(),
  packData: z.record(z.string(), z.unknown()),
  evidence: z.string().max(500).nullish(),
});

export const classificationRef = z.object({ id: Id.schema });

export const pendingList = z.object({ legalEntityId: Id.schema.optional() });
