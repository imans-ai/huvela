import { candidaciesInputs, retractNote } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/notes/[id]/retract — retracts one's own note. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.retractInput,
  operation: retractNote,
});
