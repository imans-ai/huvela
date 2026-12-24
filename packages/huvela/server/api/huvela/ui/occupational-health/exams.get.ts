import { z } from 'zod';
import { examWorklist } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, listParams } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.occupational_health.view',
  input: z.object({ ...listParams, view: z.enum(['needs', 'exams', 'appointments', 'referrals', 'imports']).optional() }),
  operation: examWorklist,
});
