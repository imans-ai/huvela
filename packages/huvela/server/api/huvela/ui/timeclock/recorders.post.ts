import { recorderInputs, saveRecorder } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/timeclock/recorders — adds an external Recorder (a clock or a program whose marks are imported). */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: recorderInputs.addRecorderInput,
  operation: saveRecorder,
  status: 201,
});
