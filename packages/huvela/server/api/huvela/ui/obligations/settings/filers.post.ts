import { definitionsInputs, setFiler } from '../../../../../areas/obligations';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/obligations/settings/filers — sets who files a Filing Family at a Legal Entity from a date (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.obligations.configure',
  input: definitionsInputs.filerInput,
  operation: setFiler,
});
