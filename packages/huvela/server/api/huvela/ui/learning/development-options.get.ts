import { developmentLearningOptions } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { z } from 'zod';

export default defineHuvelaRoute({ permission: 'huvela.learning.request', input: z.object({}), operation: developmentLearningOptions });
