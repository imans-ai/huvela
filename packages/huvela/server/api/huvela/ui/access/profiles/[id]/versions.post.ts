import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { accessInputs, createProfileVersion } from '../../../../../../kernel/access';

/** POST /api/huvela/ui/access/profiles/[id]/versions — the next version of a profile (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.access.manage',
  input: accessInputs.profileVersionInput,
  operation: createProfileVersion,
  status: 201,
});
