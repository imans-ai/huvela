import { z } from 'zod';
import { custodySettings } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.configure', input: z.object({ legalEntityId: Id.schema }), operation: custodySettings });
