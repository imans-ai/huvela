import { z } from 'zod';
import { referralInstructions } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.self.use', operation: referralInstructions, input: z.object({ id: Id.schema }) });
