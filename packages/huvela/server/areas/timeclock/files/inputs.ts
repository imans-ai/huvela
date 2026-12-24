/** Route inputs of the `files` group, the same shapes as its operations. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const importFileInput = z.object({
  recorderId: Id.schema,
  file: z.object({
    name: z.string().min(1).max(200),
    /** The file's bytes, base64. */
    content: z.string().min(1),
  }),
});

export const sourceFilesInput = z.object({ recorderId: Id.schema });

export const sourceFileInput = z.object({ sourceFileId: Id.schema });

export const inboxInput = z.object({
  recorderId: Id.schema.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const attributeInput = z.object({
  journalId: Id.schema,
  relationshipId: Id.schema,
  reason: z.string().min(1).max(2000),
});

export const acquisitionInput = z.object({
  establishmentId: Id.schema.optional(),
  recorderId: Id.schema.optional(),
  from: LocalDate.schema,
  to: LocalDate.schema,
});
