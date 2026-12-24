import { z } from 'zod';
import { certifications } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.learning.compliance', input: z.object({ date: LocalDate.schema }), operation: certifications });
