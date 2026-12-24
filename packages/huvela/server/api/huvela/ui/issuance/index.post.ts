import { z } from 'zod';
import { perform } from '../../../../areas/issuance';
import { BUNDLE_LIMIT } from '../../../../kernel/documents';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.issuance.perform', operation: perform,
  input: z.object({ relationshipId: Id.schema, place: z.string().trim().min(1).max(200), selections: z.array(z.object({
    source: z.string().max(80), key: z.string().max(200), optionId: Id.schema.optional(), quantity: z.number().int().positive(),
    size: z.string().max(80).optional(), guidance: z.string().max(2000).optional(), exceptionReason: z.string().max(2000).optional(),
    condition: z.string().max(80).optional(),
  })).min(1).max(BUNDLE_LIMIT) }),
});
