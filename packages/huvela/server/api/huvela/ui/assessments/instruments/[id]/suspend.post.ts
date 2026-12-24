import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { assessmentsInputs, suspendInstrument } from '../../../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/instruments/[id]/suspend — stops new offers and starts (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.suspendInput,
  operation: suspendInstrument,
});
