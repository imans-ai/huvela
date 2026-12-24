import { z } from 'zod';
import { myHealth } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({}), operation: myHealth });
