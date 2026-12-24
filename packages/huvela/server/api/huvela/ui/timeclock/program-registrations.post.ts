import { z } from 'zod';
import { saveProgramRegistration } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.timeclock.register',
  input: z.object({
    legalEntityId: Id.schema,
    program: z.enum(['treatment', 'recorder']),
    details: z.object({
      name: z.string(), release: z.string(), developerKind: z.enum(['cnpj', 'cpf']), developerNumber: z.string(),
      developerName: z.string(), email: z.string(), inpiNumber: z.string().max(150).optional(),
      buildFingerprint: z.string().max(150).optional(), attrDocumentVersionId: Id.schema.optional(),
    }),
  }),
  operation: saveProgramRegistration,
});
