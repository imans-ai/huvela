import { z } from 'zod';
import { sessions } from '../../../../../areas/performance';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: z.object({ cycleId: Id.schema.optional() }), operation: sessions });
