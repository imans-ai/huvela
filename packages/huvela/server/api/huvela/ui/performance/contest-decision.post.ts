import { CONTEST_DECIDE, decideContest, reviewsInputs } from '../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: CONTEST_DECIDE, input: reviewsInputs.contestDecisionInput, operation: decideContest });
