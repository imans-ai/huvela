import { z } from 'zod';
import { cancelAction } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.actions_manage', operation: cancelAction, input: z.strictObject({ id: Id.schema, reason: z.string().trim().min(1) }) });
