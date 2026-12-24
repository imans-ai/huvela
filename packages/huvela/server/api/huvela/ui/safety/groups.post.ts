import { z } from 'zod';
import { saveGroupVersion } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.safety.exposure_manage',
  input: z.object({
    groupId: Id.schema.optional(), establishmentId: Id.schema, name: z.string().trim().min(1).max(200), code: z.string().max(80),
    activities: z.string().trim().min(1).max(4000), environmentIds: z.array(Id.schema).min(1).max(100), technicalDocumentId: Id.schema,
    hazards: z.array(z.object({ category: z.enum(['physical', 'chemical', 'biological', 'ergonomic', 'accident', 'psychosocial']).nullable(), code: z.string().trim().min(1).max(100) })).min(1).max(100),
  }),
  operation: saveGroupVersion,
});
