import { defineHuvelaRoute } from '../../../../../kernel/http';
import { comparisonRounds, resultsInputs } from '../../../../../areas/climate';

export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: resultsInputs.empty,
  operation: comparisonRounds,
});
