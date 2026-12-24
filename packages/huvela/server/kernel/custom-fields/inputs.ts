/**
 * The shapes the custom-fields routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: keys, labels, options, values and dates are checked by the module.
 */
import { z } from 'zod';
import { DATA_CLASSES } from '../../db/schema/columns';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { CUSTOM_FIELD_TYPES } from './schema';

const labels = z.record(z.string().trim().min(2).max(20), z.string().max(200));
const option = z.object({ code: z.string().trim().min(1).max(64), labels, active: z.boolean().optional() });
const entity = z.string().trim().min(1).max(100);

export const fieldsQuery = z.object({});

export const fieldInput = z.object({
  entity,
  key: z.string().trim().min(1).max(63),
  type: z.enum(CUSTOM_FIELD_TYPES),
  dataClass: z.enum(DATA_CLASSES),
  labels,
  effectiveDated: z.boolean(),
  options: z.array(option).max(200).nullish(),
  catalogKind: z.string().trim().min(1).max(100).nullish(),
});

export const changeFieldInput = z.object({
  id: Id.schema,
  labels,
  options: z.array(option).max(200).nullish(),
});

export const archiveFieldInput = z.object({
  id: Id.schema,
});

export const valuesQuery = z.object({
  entity,
  recordId: Id.schema,
  on: LocalDate.schema.optional(),
}).transform(({ recordId, ...rest }) => ({ ...rest, recordIds: [recordId] }));

/** A value in its wire form: text, a decimal string or number, a date, a boolean, a code, codes, an id; `null` clears it. */
const value = z.union([z.string().max(2000), z.number(), z.boolean(), z.array(z.string().max(64)).max(200)]).nullable();

export const setValueInput = z.object({
  entity,
  recordId: Id.schema,
  field: z.string().trim().min(1).max(63),
  value,
  from: LocalDate.schema.nullish(),
  correction: z.boolean().optional(),
  reason: z.string().trim().max(500).nullish(),
});
