import { z } from 'zod';
import { inspectionExport } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.timeclock.inspect',
  input: z.object({ establishmentId: Id.schema, timePeriodId: Id.schema, signer: z.enum(['developer', 'employer']).optional() }),
  operation: inspectionExport,
});
