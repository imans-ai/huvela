import { z } from 'zod';
import { ALERT_MANAGE, saveAlertRule } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: ALERT_MANAGE, input: z.object({
  viewId: Id.schema, cadence: z.enum(['week', 'month']), recipientUserIds: z.array(z.string().min(1).max(128)).min(1).max(50),
  comparison: z.enum(['above', 'below', 'change']), threshold: z.number(), coordinates: z.record(z.string(), z.string()).optional(), openTask: z.boolean().optional(),
}).strict(), operation: saveAlertRule });
