import { recorderInputs, saveRecorder } from '../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PUT /api/huvela/ui/timeclock/recorders/[recorderId] — renames a Recorder or changes who made an external one (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: recorderInputs.changeRecorderInput,
  operation: saveRecorder,
});
