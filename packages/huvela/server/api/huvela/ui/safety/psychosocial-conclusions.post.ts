import { psychosocial, psychosocialInputs } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.psychosocial_manage', operation: psychosocial.recordConclusion, input: psychosocialInputs.conclusionsInput });
