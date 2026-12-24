import { z } from 'zod';
import { providerChoices } from '../../../../areas/wellbeing';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.wellbeing.manage', input: z.object({ search: z.string().optional() }), operation: providerChoices });
