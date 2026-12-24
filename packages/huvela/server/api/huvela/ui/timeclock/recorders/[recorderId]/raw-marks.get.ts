import { exportRawFile, journalInputs } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/recorders/[recorderId]/raw-marks — the raw marks file (not an AFD) for a range of local dates; logged. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: journalInputs.rawExportInput,
  operation: exportRawFile,
});
