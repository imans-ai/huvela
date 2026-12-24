import { z } from 'zod';
import { setSpaceRole, spacesInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: spacesInputs.spaceQuery.extend({ personId: Id.schema, role: z.enum(['owner', 'moderator']).nullable() }), operation: setSpaceRole });
