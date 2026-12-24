import { z } from 'zod';
import { holdings } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.learning.compliance', input: z.object({ personId: Id.schema, date: LocalDate.schema }), operation: holdings });
