import { candidaciesInputs, addNote } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/notes — adds a note to a Candidacy. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.participate',
  input: candidaciesInputs.noteInput,
  operation: addNote,
});
