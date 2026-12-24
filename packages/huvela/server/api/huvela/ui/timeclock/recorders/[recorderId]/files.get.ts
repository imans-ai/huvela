import { fileInputs, sourceFiles } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/recorders/[recorderId]/files — the raw files of a Recorder with their import, newest first. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: fileInputs.sourceFilesInput,
  operation: sourceFiles,
});
