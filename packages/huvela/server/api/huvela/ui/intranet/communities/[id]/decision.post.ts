import { z } from 'zod';
import { decideJoinRequest } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: z.object({ id: Id.schema, personId: Id.schema, approve: z.boolean() }), operation: decideJoinRequest });
