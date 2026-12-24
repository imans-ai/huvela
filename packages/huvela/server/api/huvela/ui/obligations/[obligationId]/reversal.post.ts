import { obligationsInputs, decideReversed } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/[obligationId]/reversal — keeps or lapses an obligation whose trigger was reversed after delivery (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.manage',
  input: obligationsInputs.reversedInput,
  operation: decideReversed,
});
