import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { roundsInputs, surveySeries } from '../../../../../../areas/climate';

/** GET /api/huvela/ui/climate/surveys/[surveyId]/series — the Series of a Survey. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: roundsInputs.surveyId,
  operation: surveySeries,
});
