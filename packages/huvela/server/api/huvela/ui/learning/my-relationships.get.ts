import { z } from 'zod';
import { myLearningRelationships } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.request', input: z.object({}), operation: myLearningRelationships });
