import { bindInterviewKit, evaluationInputs } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: evaluationInputs.bindKitInput,
  operation: bindInterviewKit,
});
