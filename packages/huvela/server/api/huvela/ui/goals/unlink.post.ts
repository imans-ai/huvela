import { unlink, unlinkInput } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: unlinkInput, operation: unlink });
