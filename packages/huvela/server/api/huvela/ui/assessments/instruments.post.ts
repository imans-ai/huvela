import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, saveInstrument } from '../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/instruments — creates an Organization's instrument (its first version). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.instrumentInput,
  operation: saveInstrument,
  status: 201,
});
