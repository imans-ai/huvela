/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them). Shape only: the
 * group checks dates, periods and who may act.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { DIRECTORY_KINDS } from './domain/listing';

export const directoryQuery = z.object({
  text: z.string().max(200).optional(),
  unitId: Id.schema.optional(),
  legalEntityId: Id.schema.optional(),
  kind: z.enum(DIRECTORY_KINDS).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

export const typeaheadQuery = z.object({
  text: z.string().max(200),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

export const cardQuery = z.object({ personId: Id.schema });

const flag = z.enum(['true', 'false']).transform(value => value === 'true');

export const chartQuery = z.object({
  rootUnitId: Id.schema.optional(),
  personId: Id.schema.optional(),
  relationshipId: Id.schema.optional(),
  depth: z.coerce.number().int().min(1).max(50).optional(),
  dottedLines: flag.optional(),
  date: LocalDate.schema.optional(),
  view: z.enum(['units', 'people']).optional(),
});

export const restrictionsQuery = z.object({ personId: Id.schema });

export const setRestrictionInput = z.object({
  personId: Id.schema,
  reason: z.string().max(1000),
  validFrom: LocalDate.schema.nullish(),
  validTo: LocalDate.schema.nullish(),
});

export const liftRestrictionInput = z.object({
  restrictionId: Id.schema,
  on: LocalDate.schema.nullish(),
  reason: z.string().max(1000).nullish(),
});

export const incomingQuery = z.object({});
