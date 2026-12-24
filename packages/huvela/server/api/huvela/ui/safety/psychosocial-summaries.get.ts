import { z } from 'zod';
import { psychosocial } from '../../../../areas/safety';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';

const list = defineQuery('safety.psychosocialSummaries', ctx => psychosocial.listAssessments(ctx, { audience: 'summary' }));

export default defineHuvelaRoute({ permission: 'huvela.safety.psychosocial_summary', operation: list, input: z.object({}) });
