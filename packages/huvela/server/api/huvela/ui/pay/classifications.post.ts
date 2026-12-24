import { payElementsInputs, proposeClassification } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/classifications — proposes a classification version and opens its Approval Case. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payElementsInputs.classificationInput,
  operation: proposeClassification,
  status: 201,
});
