import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveSurveyDraft, surveysInputs } from '../../../../areas/climate';

/** POST /api/huvela/ui/climate/surveys — creates a Survey, from a template or from content. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: surveysInputs.createSurvey,
  operation: saveSurveyDraft,
  status: 201,
});
