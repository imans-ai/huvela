import { RESULTS_AMEND, amendResult, reviewsInputs } from '../../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: RESULTS_AMEND, input: reviewsInputs.amendmentInput, operation: amendResult });
