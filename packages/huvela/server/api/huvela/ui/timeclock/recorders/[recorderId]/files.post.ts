import { fileInputs, importRecorderFile } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/timeclock/recorders/[recorderId]/files — receives a raw file of an external Recorder and queues its import; the same file again answers the first upload. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: fileInputs.importFileInput,
  operation: importRecorderFile,
  status: 202,
});
