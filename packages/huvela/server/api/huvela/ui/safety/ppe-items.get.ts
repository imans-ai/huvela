import { z } from 'zod';
import { ppeItems } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.equipment_issue', input: z.object({ legalEntityId: Id.schema }), operation: ppeItems });
