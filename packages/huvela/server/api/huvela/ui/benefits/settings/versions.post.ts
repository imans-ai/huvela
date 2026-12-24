import { benefitPlanInputs, publishPlanVersion } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.benefits.configure', input: benefitPlanInputs.publishVersion, operation: publishPlanVersion });
