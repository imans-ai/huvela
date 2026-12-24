import { setRehireNote, offboardingInputs } from '../../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/offboarding/rehire — sets a Rehire Note (review advised). */
export default defineHuvelaRoute({
  permission: 'huvela.rehire_notes.manage',
  input: offboardingInputs.rehireNoteInput,
  operation: setRehireNote,
});
