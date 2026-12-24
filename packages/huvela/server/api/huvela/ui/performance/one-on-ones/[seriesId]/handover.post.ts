import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, writeHandoverNote } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/one-on-ones/[seriesId]/handover — the outgoing manager writes the handover note. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.handoverInput,
  operation: writeHandoverNote,
});
