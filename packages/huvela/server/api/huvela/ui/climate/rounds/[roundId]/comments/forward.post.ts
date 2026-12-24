import { commentInputs, forwardComment } from '../../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate_comments.review', input: commentInputs.ref, operation: forwardComment });
