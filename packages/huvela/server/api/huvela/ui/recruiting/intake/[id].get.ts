import { z } from 'zod';
import { intake } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input: z.object({ id: Id.schema }), operation: intake });
