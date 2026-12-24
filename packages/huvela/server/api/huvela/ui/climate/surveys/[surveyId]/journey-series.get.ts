import { journeySeriesOfSurvey, roundsInputs } from '../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: roundsInputs.surveyId,
  operation: journeySeriesOfSurvey,
});
