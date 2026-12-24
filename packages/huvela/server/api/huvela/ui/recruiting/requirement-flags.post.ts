import { z } from 'zod';
import { decideRequirementFlags } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: z.object({ candidacyId: Id.schema, flagIds: z.array(Id.schema).min(1).max(40), decision: z.enum(['confirmed', 'overridden']) }),
  operation: decideRequirementFlags,
});
