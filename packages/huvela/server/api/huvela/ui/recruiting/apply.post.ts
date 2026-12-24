import { z } from 'zod';
import { applyInternally } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({ postingVersionId: Id.schema, answers: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string()), z.null()])) }),
  operation: applyInternally,
});
