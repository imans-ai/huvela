import { psychosocial, psychosocialInputs } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.questionnaire.minimum_lower', operation: psychosocial.setMinimum, input: psychosocialInputs.minimumInput });
