import { z } from 'zod';
import { JUDGEMENTS, recordReview } from '../../../../../../areas/insights';
import { actionPlansInputs } from '../../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { LocalDate } from '../../../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.insights.view',
  input: actionPlansInputs.planQuery.extend({
    on: LocalDate.schema, observation: z.string().trim().min(1).max(2000), judgement: z.enum(JUDGEMENTS),
  }),
  operation: recordReview,
});
