import { candidaciesInputs, talentProfile } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/talent/[personId] — the Talent Profile, in the viewer's role. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.byPerson,
  operation: talentProfile,
});
