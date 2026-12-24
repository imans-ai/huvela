import { z } from 'zod';
import { setSpaceMemberList, spacesInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: spacesInputs.spaceQuery.extend({ show: z.boolean() }), operation: setSpaceMemberList });
