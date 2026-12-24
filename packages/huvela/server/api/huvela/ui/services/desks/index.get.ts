import { deskInputs, desks } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/services/desks — every Desk with the Persons it names, for the settings page. */
export default defineHuvelaRoute({
  permission: 'huvela.services.configure',
  input: deskInputs.desksQuery,
  operation: desks,
});
