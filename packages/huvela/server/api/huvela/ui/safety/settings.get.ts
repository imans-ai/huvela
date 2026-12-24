import { z } from 'zod';
import { psychosocial } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.configure', input: z.object({}), operation: psychosocial.psychosocialSettings });
