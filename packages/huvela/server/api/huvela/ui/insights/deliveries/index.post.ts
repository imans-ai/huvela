import { z } from 'zod';
import { EXPLORE, scheduleDelivery } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: EXPLORE, input: z.object({
  viewId: Id.schema, cadence: z.enum(['week', 'month']), recipientUserIds: z.array(z.string().min(1).max(128)).min(1).max(50),
}).strict(), operation: scheduleDelivery });
