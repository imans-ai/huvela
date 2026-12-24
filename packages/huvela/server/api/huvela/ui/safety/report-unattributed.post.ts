import { z } from 'zod';
import { reportUnattributed } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.self.use', operation: reportUnattributed, input: z.strictObject({
  establishmentId: Id.schema, reportedAs: z.enum(['near_miss', 'hazard', 'work_refusal']), account: z.string().trim().min(1).max(8000),
}) });
