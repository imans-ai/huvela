import { z } from 'zod';
import { setSpaceLevel, spacesInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: spacesInputs.spaceQuery.extend({ level: z.enum(['normal', 'following', 'muted']) }), operation: setSpaceLevel });
