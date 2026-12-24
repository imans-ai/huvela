/**
 * The shapes the Notice Screen routes accept, as zod schemas. Shape only: names, Establishments,
 * Audiences, languages and the rotation are checked by the module, which reports each refused path.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';

export const enrolInput = z.object({
  name: z.string().max(200),
  establishmentId: Id.schema,
  audience: z.unknown().optional(),
  locale: z.string().max(10).nullable().optional(),
  rotationSeconds: z.number().int().nullable().optional(),
});

export const feedQuery = z.object({});
