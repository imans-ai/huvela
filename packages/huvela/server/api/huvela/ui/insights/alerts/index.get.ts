import { z } from 'zod';
import { ALERT_MANAGE, alertRules } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ALERT_MANAGE, input: z.object({}).strict(), operation: alertRules });
