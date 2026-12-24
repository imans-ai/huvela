import { z } from 'zod';
import { request, requestInput } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.request', operation: request,
  input: requestInput.extend({ lens: z.enum(['self', 'team']).optional() }) });
