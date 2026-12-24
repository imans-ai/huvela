import { z } from 'zod';
import { matrix } from '../../../../../areas/performance';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: z.object({ sessionId: Id.schema.optional(), cycleId: Id.schema.optional(), unitId: Id.schema.optional(), personId: Id.schema.optional() }), operation: matrix });
