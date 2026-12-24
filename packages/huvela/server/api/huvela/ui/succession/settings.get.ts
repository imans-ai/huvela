import { z } from 'zod';
import { successionSettings } from '../../../../areas/succession';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.succession.configure', input: z.object({}), operation: successionSettings });
