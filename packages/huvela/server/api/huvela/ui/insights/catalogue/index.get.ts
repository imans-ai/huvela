import { z } from 'zod';
import { metricCatalogue } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.insights.view', input: z.object({}).strict(), operation: metricCatalogue });
