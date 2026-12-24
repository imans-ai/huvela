import { z } from 'zod';
import { teamNominations } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.team.use', input: z.object({ relationshipId: Id.schema }), operation: teamNominations });
