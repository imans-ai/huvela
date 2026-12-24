import { reconcileKit, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/reconcile — what a move proposes to keep, return, add or carry over. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.view',
  input: equipmentInputs.reconcileQuery,
  operation: reconcileKit,
});
