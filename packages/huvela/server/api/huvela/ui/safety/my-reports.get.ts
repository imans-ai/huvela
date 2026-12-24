import { z } from 'zod';
import { occurrences } from '../../../../areas/safety';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';

const myReports = defineQuery('safety.myReports', (ctx, _input: Record<string, never>) => occurrences(ctx, { role: 'reporter' }));
export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({}), operation: myReports });
