import { candidaciesInputs, saveProfile } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/talent/[personId]/profile — writes the Talent Profile's content. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.profileInput,
  operation: saveProfile,
});
