import { z } from 'zod';
import { inspectionOptions } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.timeclock.inspect', input: z.object({}), operation: inspectionOptions });
