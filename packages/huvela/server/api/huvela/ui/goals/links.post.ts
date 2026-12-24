import { link, linkInput } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: linkInput, operation: link, status: 201 });
