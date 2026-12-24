import { recordHandoverNote, updateInputs } from '../../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/goals/goals/[goalId]/handover-note — the previous manager's hand-over note on a goal. */
export default defineHuvelaRoute({
  permission: 'huvela.goals.use',
  input: updateInputs.handoverNoteInput,
  operation: recordHandoverNote,
  status: 201,
});
