import { z } from 'zod';
import { consentToEthicsHandover } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.self.use', operation: consentToEthicsHandover, input: z.object({ id: Id.schema, consent: z.literal(true) }) });
