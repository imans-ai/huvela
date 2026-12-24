import { decideTreatment, treatmentInputSchemas } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/treatments/[requestId]/decide — the approver decides the request's active step (the approvals kernel checks who may). */
export default defineHuvelaRoute({
  permission: 'huvela.approvals.decide',
  input: treatmentInputSchemas.decideInput,
  operation: decideTreatment,
});
