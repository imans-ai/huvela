import { z } from 'zod';
import { myVariable } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.strictObject({}), operation: myVariable });
