import { fileInputs, sourceFileContent } from '../../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/files/[sourceFileId]/content — one raw file as it was received, byte for byte (base64). */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: fileInputs.sourceFileInput,
  operation: sourceFileContent,
});
