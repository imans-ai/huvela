import { z } from 'zod';
import { diversityFunnel } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.insights_view', input: z.object({ period: z.string().regex(/^\d{4}-Q[1-4]$/), dimension: z.string().max(80) }), operation: diversityFunnel });
