import { z } from 'zod';
import { figures } from '../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.insights.view', input: z.object({ date: LocalDate.schema.optional() }).strict(), operation: figures });
