import { z } from 'zod';
import { dueFor } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.issuance.perform', input: z.object({ relationshipId: Id.schema }), operation: dueFor });
