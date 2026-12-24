import { exportProfile, handoffInputs } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/worktime/export-profile — a Legal Entity's Export Profile. */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.profileRef,
  operation: exportProfile,
});
