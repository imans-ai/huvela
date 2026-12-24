import { z } from 'zod';
import { inspections } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', operation: inspections, input: z.object({}) });
