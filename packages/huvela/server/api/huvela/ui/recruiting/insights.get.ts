import { z } from 'zod';
import { recruitingInsights } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.insights_view', input: z.object({}), operation: recruitingInsights });
