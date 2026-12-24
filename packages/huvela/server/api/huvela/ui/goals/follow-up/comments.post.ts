import { comment, commentInput } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: commentInput, operation: comment });
