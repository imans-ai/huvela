import { z } from 'zod';
import { quotaWorklist } from '../../../../areas/occupational-health';
import { defineHuvelaRoute, listParams } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.quota_assess', input: z.object(listParams), operation: quotaWorklist });
