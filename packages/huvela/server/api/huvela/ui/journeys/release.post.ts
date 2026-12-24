import { engineInputs, releaseJourney } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/journeys/release — releases a proposed Journey. */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.manage',
  input: engineInputs.journeyInput,
  operation: releaseJourney,
});
