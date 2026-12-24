import { z } from 'zod';
import { report, reportInput } from '../../../../areas/services';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: z.object({ measure: reportInput.shape.measure, by: reportInput.shape.by, ...reportInput.shape.period.shape })
    .transform(({ measure, by, from, to }) => ({ measure, by, period: { from, to } })),
  operation: report,
});
