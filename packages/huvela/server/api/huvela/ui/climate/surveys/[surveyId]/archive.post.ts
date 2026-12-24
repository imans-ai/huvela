import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { archiveSurvey, surveysInputs } from '../../../../../../areas/climate';

/** POST /api/huvela/ui/climate/surveys/[surveyId]/archive — archives a Survey (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: surveysInputs.surveyId,
  operation: archiveSurvey,
});
