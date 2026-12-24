import { defineHuvelaRoute } from '../kernel/http';
import { accessInputs, personaChoices } from '../kernel/access';

/** GET /api/huvela/ui/access/personas — the demo personas (none outside a demo Organization). */
export default defineHuvelaRoute({
  permission: 'huvela.demo.switch',
  demoOnly: true,
  noStore: true,
  input: accessInputs.none,
  operation: personaChoices,
});
