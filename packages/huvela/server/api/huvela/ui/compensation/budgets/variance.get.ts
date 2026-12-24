import { z } from 'zod';
import { budgetVariance } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.people_cost.view', input: z.object({ versionId: Id.schema, from: LocalDate.schema, to: LocalDate.schema }).transform(({ versionId, from, to }) => ({ versionId, period: { from, to } })), operation: budgetVariance });
