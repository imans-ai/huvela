import { z } from 'zod';
import { metricDefinition } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.insights.view', input: z.object({ metric: z.string().min(1) }).strict(), operation: metricDefinition });
