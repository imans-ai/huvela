import { z } from 'zod';
import { benefitProviderChoices } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.benefits.configure', input: z.object({}), operation: benefitProviderChoices });
