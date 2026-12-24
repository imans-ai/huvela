import { confirmRehireNote, offboardingInputs } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/rehire/confirm — a second holder confirms a Rehire Note (If-Match: its version). */
export default defineHuvelaRoute({
  permission: 'huvela.rehire_notes.manage',
  input: offboardingInputs.confirmRehireInput,
  operation: confirmRehireNote,
});
