import { payElementsInputs, submitClassification } from '../../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/pay/classifications/[id]/submit — sends a proposed starter version to its Approval Case. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payElementsInputs.classificationRef,
  operation: submitClassification,
});
