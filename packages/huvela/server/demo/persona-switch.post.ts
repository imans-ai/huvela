import { defineHuvelaRoute } from '../kernel/http';
import { accessInputs, switchPersona } from '../kernel/access';

/** POST /api/huvela/ui/access/personas/switch — acts as a demo persona (demo Organizations only). */
export default defineHuvelaRoute({
  permission: 'huvela.demo.switch',
  demoOnly: true,
  input: accessInputs.personaInput,
  operation: switchPersona,
});
