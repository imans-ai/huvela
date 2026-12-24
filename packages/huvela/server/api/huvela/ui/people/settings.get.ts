import { peopleSettings, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/people/settings — the people area's Organization settings, every declared key with its value. */
export default defineHuvelaRoute({
  permission: 'huvela.people.configure',
  input: personsInputs.settingsQuery,
  operation: peopleSettings,
});
