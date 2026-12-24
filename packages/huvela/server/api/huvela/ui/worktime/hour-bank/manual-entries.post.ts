import { bankInputs, postManualEntry } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/hour-bank/manual-entries — a manual entry, decided by a second holder. */
export default defineHuvelaRoute({
  permission: 'huvela.hour_bank.adjust',
  input: bankInputs.manualEntryInput,
  operation: postManualEntry,
  status: 201,
});
