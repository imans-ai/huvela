import { z } from 'zod';
import { authorizations } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.authorizations_manage', input: z.object({}), operation: authorizations });
