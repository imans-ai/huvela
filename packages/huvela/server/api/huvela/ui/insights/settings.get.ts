import { z } from 'zod';
import { INSIGHTS_CONFIGURE, settings } from '../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: INSIGHTS_CONFIGURE, input: z.record(z.string(), z.never()), operation: settings });
