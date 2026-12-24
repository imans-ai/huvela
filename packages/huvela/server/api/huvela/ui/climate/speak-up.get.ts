import { z } from 'zod';
import { speakUpDoors } from '../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({}), operation: speakUpDoors });
