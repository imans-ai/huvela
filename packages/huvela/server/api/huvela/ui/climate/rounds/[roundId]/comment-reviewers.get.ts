import { commentInputs, commentReviewers } from '../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate.manage', input: commentInputs.round, operation: commentReviewers });
