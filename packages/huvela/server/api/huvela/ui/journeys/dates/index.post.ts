import { engineInputs, applyDateChange } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/dates — moves Reference Dates of a Journey. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.manage',
  input: engineInputs.dateChangeInput,
  operation: applyDateChange,
});
