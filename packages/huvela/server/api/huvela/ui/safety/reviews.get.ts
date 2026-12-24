import { z } from 'zod';
import { exposureReviews } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', input: z.object({ relationshipId: Id.schema.optional() }), operation: exposureReviews });
