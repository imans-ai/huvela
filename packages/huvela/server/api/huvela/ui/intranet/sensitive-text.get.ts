import { z } from 'zod';
import { sensitiveTextTerms } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.view',
  input: z.object({}),
  operation: sensitiveTextTerms,
});
