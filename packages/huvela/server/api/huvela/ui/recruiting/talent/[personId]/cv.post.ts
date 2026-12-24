import { candidaciesInputs, uploadCv } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/talent/[personId]/cv — uploads the current CV. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.cvInput,
  operation: uploadCv,
});
