/**
 * The shapes the catalog routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: codes, labels, mappings and dates are checked by the module.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { LocalDate } from '../time';

const kind = z.string().trim().min(1).max(100);
const labels = z.record(z.string().trim().min(2).max(20), z.string().max(200));
const mapping = z.object({ pack: z.string().trim().min(1).max(20), code: z.string().trim().min(1).max(40) }).nullish();

export const itemsQuery = z.object({
  kind,
  on: LocalDate.schema.optional(),
  legalEntityId: Id.schema.optional(),
});

export const kindQuery = z.object({
  kind,
  on: LocalDate.schema.optional(),
});

export const kindsQuery = z.object({});

export const itemInput = z.object({
  kind,
  code: z.string().trim().min(1).max(64),
  labels,
  activeFrom: LocalDate.schema.nullish(),
  mapping,
});

export const relabelInput = z.object({
  id: Id.schema,
  labels,
});

export const deactivateInput = z.object({
  id: Id.schema,
  from: LocalDate.schema.nullish(),
});

export const mapInput = z.object({
  id: Id.schema,
  mapping: mapping.transform(value => value ?? null),
  on: LocalDate.schema.nullish(),
});
