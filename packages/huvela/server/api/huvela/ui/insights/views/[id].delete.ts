import { z } from 'zod';
import { EXPLORE, deleteView } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: EXPLORE, input: z.object({ id: Id.schema }).strict(), operation: deleteView });
