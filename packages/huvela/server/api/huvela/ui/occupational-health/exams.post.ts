import { z } from 'zod';
import { openExamNeed } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.occupational_health.exams_manage', operation: openExamNeed,
  input: z.strictObject({ relationshipId: Id.schema, anchor: z.string().min(1).max(200), purpose: z.enum(['admission', 'periodic', 'return', 'risk_change', 'termination', 'point_monitoring']) }),
});
