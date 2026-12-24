import { z } from 'zod';
import { postingsForOpening } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input: z.object({ openingId: Id.schema }), operation: postingsForOpening });
