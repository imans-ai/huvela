import { z } from 'zod';
import { received } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({ relationshipId: Id.schema.optional() }), operation: received });
