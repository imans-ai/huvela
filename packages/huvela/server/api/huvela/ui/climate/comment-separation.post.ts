import { commentInputs, setCommentSeparation } from '../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate.configure', input: commentInputs.separation, operation: setCommentSeparation });
