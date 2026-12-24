import { z } from 'zod';
import { opportunities } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.career.self', input: z.object({ relationshipId: Id.schema.optional() }), operation: opportunities });
