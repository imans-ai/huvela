/**
 * The shapes the audience routes accept, as zod schemas (the picker mirrors them). Shape only: the
 * criteria, the forbidden list, names and Persons are checked by the module, which reports each
 * refused path.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { PREVIEW_DIMENSIONS } from './domain/preview';

/** A definition as sent: checked by the module (`parseAudienceDefinition`). */
const definition = z.unknown();
const name = z.string().max(200);
const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');

export const previewInput = z.object({
  version: Id.schema.optional(),
  definition: definition.optional(),
  on: LocalDate.schema.optional(),
  by: z.enum(PREVIEW_DIMENSIONS).optional(),
});

export const namedQuery = z.object({
  includeArchived: flag,
});

export const createNamedInput = z.object({
  name,
  definition,
});

export const updateNamedInput = z.object({
  id: Id.schema,
  name: name.optional(),
  definition: definition.optional(),
}).transform(({ id, ...rest }) => ({ audienceId: id, ...rest }));

export const archiveNamedInput = z.object({
  id: Id.schema,
}).transform(({ id }) => ({ audienceId: id }));

export const versionQuery = z.object({
  id: Id.schema,
}).transform(({ id }) => ({ version: id }));

export const peopleQuery = z.object({
  text: z.string().max(200),
  on: LocalDate.schema.optional(),
});
