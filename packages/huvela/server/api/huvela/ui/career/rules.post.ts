import { eligibilityRulesInput, saveEligibilityRules } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.configure', input: eligibilityRulesInput, operation: saveEligibilityRules });
