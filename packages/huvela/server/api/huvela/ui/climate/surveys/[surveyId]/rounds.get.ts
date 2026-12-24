import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { roundsInputs, surveyRounds } from '../../../../../../areas/climate';

/** GET /api/huvela/ui/climate/surveys/[surveyId]/rounds — the Rounds of a Survey. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: roundsInputs.surveyId,
  operation: surveyRounds,
});
