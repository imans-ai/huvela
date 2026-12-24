import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveSurveyDraft, surveysInputs } from '../../../../../areas/climate';

/** PATCH /api/huvela/ui/climate/surveys/[surveyId] — saves the working copy (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: surveysInputs.saveSurvey,
  operation: saveSurveyDraft,
});
