import { changeMyPersonalData, personalDataInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/people/me/personal-data — the person changes a field group of their own data, or asks to: `applied` or `requested`, as the group's policy says. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: personalDataInputs.changeMineInput,
  operation: changeMyPersonalData,
});
