import { z } from 'zod';
import { myLearning } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.my_records', input: z.object({ player: z.literal('true').transform(() => true).optional() }), operation: myLearning });
