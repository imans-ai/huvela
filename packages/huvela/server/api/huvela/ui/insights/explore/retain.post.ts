import { z } from 'zod';
import { explorerQuerySchema, retainExploration } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.insights.export',
  input: z.object({ query: explorerQuerySchema, mode: z.enum(['freeze', 'export']), reason: z.string().max(500).optional() }).strict(),
  operation: retainExploration,
});
