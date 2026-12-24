import { z } from 'zod';
import { selectionRecord } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.view', input: z.object({ id: Id.schema }), operation: selectionRecord });
