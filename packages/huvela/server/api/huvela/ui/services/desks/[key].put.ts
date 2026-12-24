import { deskInputs, saveDesk } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/services/desks/[key] — creates or overwrites a Desk (send If-Match once it exists). */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: deskInputs.saveDeskInput,
  operation: saveDesk,
});
