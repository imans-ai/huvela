import { z } from 'zod';
import { decideSpaceRequest } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.intranet.spaces_manage', input: z.object({ id: Id.schema, approve: z.boolean() }), operation: decideSpaceRequest });
