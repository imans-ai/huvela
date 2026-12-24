import { defineHuvelaRoute } from '../../../../../kernel/http';
import { survey, surveysInputs } from '../../../../../areas/climate';

/** GET /api/huvela/ui/climate/surveys/[surveyId] — one Survey, as the editor reads it. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: surveysInputs.surveyId,
  operation: survey,
});
