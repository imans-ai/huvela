import { z } from 'zod';
import { board } from '../../../../../areas/performance';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: z.object({ sessionId: Id.schema }), operation: board });
