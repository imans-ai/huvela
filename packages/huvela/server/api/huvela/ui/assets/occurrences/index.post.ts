import { reportOccurrence, equipmentInputs } from '../../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/assets/occurrences — reports a loss, theft, damage or malfunction. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.request',
  input: equipmentInputs.occurrenceInput,
  operation: reportOccurrence,
  status: 201,
});
