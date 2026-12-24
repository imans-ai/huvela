import { z } from 'zod';
import { issueCertificate } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.record', input: z.object({ recordId: Id.schema, requiredSigners: z.array(z.enum(['worker', 'technical_responsible'])).optional() }), operation: issueCertificate });
