import { z } from 'zod';
import { recoverSequence } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: z.object({ recorderId: Id.schema, reason: z.string() }),
  operation: recoverSequence,
});
