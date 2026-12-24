import { defineHuvelaRoute } from '../../../../../kernel/http';
import { assessmentsInputs, saveInstrument } from '../../../../../areas/assessments';

/** PATCH /api/huvela/ui/assessments/instruments/[id] — saves the next version of an instrument (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.instrumentInput,
  operation: saveInstrument,
});
