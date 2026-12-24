import { z } from 'zod';
import { recognitions } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.recognise', input: z.object({ personId: Id.schema.optional() }), operation: recognitions });
