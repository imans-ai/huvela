import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { accessInputs, duplicateProfile } from '../../../../../../kernel/access';

/** POST /api/huvela/ui/access/profiles/[id]/duplicate — a new profile of the Organization's own from this one's current version. */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.duplicateInput,
  operation: duplicateProfile,
  status: 201,
});
