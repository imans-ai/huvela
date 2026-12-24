import { changePeopleSetting, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** PUT /api/huvela/ui/people/settings — changes one key (send `If-Match`, `0` for a key still at its default). */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: personsInputs.changeSettingInput,
  operation: changePeopleSetting,
});
