import { installStarterElements, payElementsInputs } from '../../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/pay/elements/starter — adds the starter set for a Legal Entity (classifications land proposed). */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payElementsInputs.starterInput,
  operation: installStarterElements,
});
