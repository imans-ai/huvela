import { z } from 'zod';
import { tree } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: z.object({ cycleId: Id.schema.optional(), goalId: Id.schema.optional() }), operation: tree });
