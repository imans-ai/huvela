import { attributePunch, fileInputs } from '../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/timeclock/attribution/[journalId] — attributes an imported mark, and the others of its worker identifier on that Recorder, to a relationship. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: fileInputs.attributeInput,
  operation: attributePunch,
});
