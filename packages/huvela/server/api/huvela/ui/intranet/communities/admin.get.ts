import { z } from 'zod';
import { spacesAdmin } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.spaces_manage', input: z.object({}), operation: spacesAdmin });
