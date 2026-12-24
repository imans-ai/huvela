import { z } from 'zod';
import { determinationWorklist } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, listParams } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.occupational_health.determine',
  operation: determinationWorklist,
  input: z.object({ ...listParams, view: z.enum(['to_conclude', 'restrictions']).optional() }),
});
