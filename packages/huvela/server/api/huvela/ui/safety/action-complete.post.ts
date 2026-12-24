import { z } from 'zod';
import { completeAction } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.actions_manage', operation: completeAction, input: z.strictObject({ id: Id.schema, evidence: z.array(Id.schema).optional() }) });
