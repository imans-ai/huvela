import { acquisition, fileInputs } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/acquisition — per Recorder of an Establishment (or one Recorder) and day, whether its marks have arrived. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: fileInputs.acquisitionInput,
  operation: acquisition,
});
