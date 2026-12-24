/**
 * The shapes the Spaces routes accept, as zod schemas. Shape only: names, the unit and the Audience
 * are checked by the module, which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';

export const spacesQuery = z.object({
  view: z.enum(['mine', 'all', 'discover']).optional(),
});

export const spaceQuery = z.object({
  id: Id.schema,
});

const fields = {
  name: z.string().max(400),
  description: z.string().max(4000).nullable().optional(),
  boundUnitId: Id.schema.nullable().optional(),
  /** An Audience definition, checked by the `audience` kernel. */
  audience: z.unknown().optional(),
};

export const createSpaceInput = z.object(fields);

export const updateSpaceInput = z.object({ id: Id.schema, ...fields });
