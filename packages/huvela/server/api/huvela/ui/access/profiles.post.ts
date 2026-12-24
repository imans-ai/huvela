import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, createProfile } from '../../../../kernel/access';

/** POST /api/huvela/ui/access/profiles — creates an Access Profile of the Organization's own. */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.profileInput,
  operation: createProfile,
  status: 201,
});
