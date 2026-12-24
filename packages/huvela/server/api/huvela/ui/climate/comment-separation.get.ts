import { commentInputs, commentSeparation } from '../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate.configure', input: commentInputs.empty, operation: commentSeparation });
