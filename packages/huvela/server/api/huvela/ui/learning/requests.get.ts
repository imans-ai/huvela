import { z } from 'zod';
import { learningRequests } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', operation: learningRequests, input: z.object({}) });
