import { z } from 'zod';
import { teamAuthorizations } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.team.use', input: z.object({}), operation: teamAuthorizations });
