import { z } from 'zod';
import { assignmentStatus } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', operation: assignmentStatus,
  input: z.object({ assignmentId: Id.schema.optional(), originRef: Id.schema.optional() }) });
