import { z } from 'zod';
import { rituals } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: z.object({ id: Id.schema.optional(), cycleId: Id.schema.optional() }), operation: rituals });
