import { z } from 'zod';
import { programmeStats } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.goals.manage', input: z.object({ cycleId: Id.schema, unitId: Id.schema.optional() }), operation: programmeStats });
