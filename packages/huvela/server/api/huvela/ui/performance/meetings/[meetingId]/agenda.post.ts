import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, saveAgendaItem } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/meetings/[meetingId]/agenda — adds, edits, ticks or removes an agenda item. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.agendaInput,
  operation: saveAgendaItem,
});
