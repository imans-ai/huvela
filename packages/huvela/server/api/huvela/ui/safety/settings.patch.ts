import { psychosocial, psychosocialInputs } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.configure', input: psychosocialInputs.minimumInput, operation: psychosocial.setMinimum });
