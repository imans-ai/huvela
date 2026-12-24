import { myPersonalData, personalDataInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/me/personal-data — the signed-in person's own personal data: every field group with what they may do about it, their requests and relationships. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: personalDataInputs.nothing,
  operation: myPersonalData,
});
