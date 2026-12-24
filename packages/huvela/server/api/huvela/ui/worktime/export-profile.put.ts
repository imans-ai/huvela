import { handoffInputs, saveExportProfile } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** PUT /api/huvela/ui/worktime/export-profile — saves the Export Profile (send If-Match when it exists). */
export default defineHuvelaRoute({
  permission: 'huvela.time.export',
  input: handoffInputs.saveProfileInput,
  operation: saveExportProfile,
});
