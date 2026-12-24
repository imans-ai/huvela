/** Route inputs of the `handoff` group, the same shapes as its operations. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { DAY_KINDS } from './schema';

export const handoffInput = z.object({ legalEntityId: Id.schema, timePeriodId: Id.schema, revision: z.coerce.number().int().min(1).nullable().optional() });
export const handoffRef = z.object({ handoffId: Id.schema });
export const acceptInput = handoffRef.extend({ note: z.string().max(2000).nullable().optional() });
export const diffInput = z.object({ from: Id.schema, to: Id.schema });
export const listInput = z.object({ legalEntityId: Id.schema.nullable().optional() });
export const profileRef = z.object({ legalEntityId: Id.schema });
export const saveProfileInput = z.object({
  legalEntityId: Id.schema,
  name: z.string().min(1).max(120),
  mappings: z.array(z.object({
    kind: z.string().min(1).max(60),
    band: z.union([z.literal(1), z.literal(2)]).nullable().optional(),
    night: z.boolean().nullable().optional(),
    dayKind: z.enum(DAY_KINDS).nullable().optional(),
    code: z.string().min(1).max(40),
  })).max(200),
});
