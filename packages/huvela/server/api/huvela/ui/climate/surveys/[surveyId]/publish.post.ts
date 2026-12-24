import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { publishSurvey, surveysInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/surveys/[surveyId]/publish — publishes the working copy as the next revision (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: surveysInputs.surveyId,
  operation: publishSurvey,
});
