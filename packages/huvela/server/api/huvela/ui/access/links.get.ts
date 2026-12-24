import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, listLinks } from '../../../../kernel/access';

/** GET /api/huvela/ui/access/links — the links between Host Users and Persons in force. */
export default defineHuvelaRoute({
  permission: 'huvela.access.view',
  input: accessInputs.none,
  operation: listLinks,
});
