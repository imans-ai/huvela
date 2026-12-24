import { z } from 'zod';
import { timeOffReachSettings } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.time_off.configure', input: z.object({}), operation: timeOffReachSettings });
