import { requestEligibilityException, requestEligibilityExceptionInput } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.self', input: requestEligibilityExceptionInput, operation: requestEligibilityException });
