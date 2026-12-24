import { confirmRaters, reviewsInputs } from '../../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'any-session', input: reviewsInputs.confirmInput, operation: confirmRaters });
