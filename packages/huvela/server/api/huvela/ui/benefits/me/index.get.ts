import { z } from 'zod';
import { myBenefits } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.benefits.self', input: z.object({}), operation: myBenefits });
