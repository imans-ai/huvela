import { z } from 'zod';
import { exposureRegister } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', input: z.object({ groupId: Id.schema.optional() }), operation: exposureRegister });
