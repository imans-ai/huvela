import { z } from 'zod';
import { myNominations, promotionNominate } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: promotionNominate, input: z.object({ relationshipId: Id.schema }), operation: myNominations });
