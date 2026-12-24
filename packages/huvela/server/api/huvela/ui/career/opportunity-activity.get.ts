import { z } from 'zod';
import { myOpportunityActivity } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.career.self', input: z.object({ relationshipId: Id.schema }), operation: myOpportunityActivity });
