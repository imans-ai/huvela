import { retractComment, retractCommentInput } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: retractCommentInput, operation: retractComment });
