import { z } from 'zod';
import { nominations } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.career.promotions_nominate', input: z.object({ relationshipId: Id.schema.optional() }), operation: nominations });
