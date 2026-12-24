import { z } from 'zod';
import { editAuthorizations } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.safety.authorizations_manage',
  input: z.object({ action: z.enum(['activity', 'draft', 'issue', 'hold', 'revoke', 'attest', 'notice']), fields: z.record(z.string(), z.string()) }),
  operation: editAuthorizations,
});
