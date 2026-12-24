import { closeRecorder, recorderInputs } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/timeclock/recorders/[recorderId]/close — closes a Recorder: it records nothing more, its chain stays (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: recorderInputs.closeRecorderInput,
  operation: closeRecorder,
});
