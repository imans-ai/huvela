import { defineHuvelaRoute } from '../kernel/http';
import { accessInputs, leavePersona } from '../kernel/access';

/** POST /api/huvela/ui/access/personas/leave — stops acting as a demo persona (demo Organizations only). */
export default defineHuvelaRoute({
  permission: 'huvela.demo.switch',
  demoOnly: true,
  input: accessInputs.none,
  operation: leavePersona,
});
