import { recorderInputs, recorderOptions } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/timeclock/recorder-options — what the form that adds an external Recorder offers for a Legal Entity: classifications and the agreement clauses a REP-A may name. */
export default defineHuvelaRoute({
  permission: 'huvela.timeclock.manage',
  input: recorderInputs.recorderOptionsInput,
  operation: recorderOptions,
});
