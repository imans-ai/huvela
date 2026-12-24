import { z } from 'zod';
import { referToEthicsChannel } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: referToEthicsChannel, input: z.object({ id: Id.schema }) });
