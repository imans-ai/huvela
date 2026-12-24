import { interestInput, withdrawInterest } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.self', input: interestInput, operation: withdrawInterest });
