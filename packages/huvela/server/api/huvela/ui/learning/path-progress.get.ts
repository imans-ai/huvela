import { z } from 'zod';
import { pathProgress } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.my_records', input: z.object({ assignmentId: Id.schema, lens: z.literal('self').default('self') }), operation: pathProgress });
