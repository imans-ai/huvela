import { z } from 'zod';
import { technicalRegister } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.documents_manage', input: z.object({ documentId: Id.schema.optional() }), operation: technicalRegister });
