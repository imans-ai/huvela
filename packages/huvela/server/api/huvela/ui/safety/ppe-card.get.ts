import { z } from 'zod';
import { ppeCard } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.equipment_issue', input: z.object({ relationshipId: Id.schema }), operation: ppeCard });
