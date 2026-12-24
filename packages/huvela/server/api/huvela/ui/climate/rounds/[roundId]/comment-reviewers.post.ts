import { commentInputs, setCommentReviewers } from '../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate.manage', input: commentInputs.reviewers, operation: setCommentReviewers });
