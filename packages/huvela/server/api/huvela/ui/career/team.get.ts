import { z } from 'zod';
import { teamCareer } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.team.use', input: z.object({ relationshipId: Id.schema.optional() }), operation: teamCareer });
