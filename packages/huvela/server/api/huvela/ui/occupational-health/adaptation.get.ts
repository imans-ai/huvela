import { z } from 'zod';
import { adaptationWorklist } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, listParams } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.occupational_health.adaptation_manage',
  operation: adaptationWorklist,
  input: z.object({ ...listParams, view: z.enum(['plans', 'requests', 'follow_up']).optional() }),
});
