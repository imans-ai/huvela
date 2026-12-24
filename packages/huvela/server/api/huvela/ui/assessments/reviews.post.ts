import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, recordTranslationReview } from '../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/reviews — records the translation review of one locale. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.reviewInput,
  operation: recordTranslationReview,
  status: 201,
});
