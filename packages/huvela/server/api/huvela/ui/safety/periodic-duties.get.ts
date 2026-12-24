import { z } from 'zod';
import { periodicDuties } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', input: z.object({ establishmentId: Id.schema }), operation: periodicDuties });
