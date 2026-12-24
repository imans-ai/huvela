import { z } from 'zod';
import { indicatorSeries } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

const date = z.string().refine(LocalDate.is).transform(LocalDate.parse);
export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: z.object({ indicatorId: Id.schema, from: date, to: date }), operation: indicatorSeries });
