import { z } from 'zod';
import { pathCertifications } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({}), operation: pathCertifications });
