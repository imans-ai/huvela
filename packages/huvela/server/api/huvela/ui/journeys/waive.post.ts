import { engineInputs, waiveItem } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/journeys/waive — waives a Journey item. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.waive',
  input: engineInputs.waiveInput,
  operation: waiveItem,
});
