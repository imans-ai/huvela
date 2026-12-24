/** Route inputs of the `recorders` group, the same shapes as its operations. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';

const identity = z.object({
  maker: z.string().max(120).nullable(),
  model: z.string().max(120).nullable(),
  serial: z.string().max(120).nullable(),
  program: z.string().max(120).nullable(),
});

export const addRecorderInput = z.object({
  legalEntityId: Id.schema,
  establishmentId: Id.schema.nullable().optional(),
  kind: z.enum(['external_device', 'external_program']),
  name: z.string().min(1).max(120),
  classification: z.string().max(40).nullable().optional(),
  externalIdentity: identity.nullable().optional(),
  backing: z.object({ agreementId: Id.schema, clauseId: Id.schema }).nullable().optional(),
});

/** The route names the Recorder `recorderId`; the operation calls it `id`. */
export const changeRecorderInput = z.object({
  recorderId: Id.schema,
  name: z.string().min(1).max(120),
  externalIdentity: identity.nullable().optional(),
}).transform(({ recorderId, ...rest }) => ({ id: recorderId, ...rest }));

export const closeRecorderInput = z.object({
  recorderId: Id.schema,
  reason: z.string().max(2000).nullable().optional(),
});

export const nothing = z.object({});

export const recorderOptionsInput = z.object({
  legalEntityId: Id.schema,
  establishmentId: Id.schema.optional(),
});
