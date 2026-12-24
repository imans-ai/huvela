import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, linkPerson } from '../../../../kernel/access';

/** POST /api/huvela/ui/access/links — links a Host User to a Person. */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.linkInput,
  operation: linkPerson,
  status: 201,
});
