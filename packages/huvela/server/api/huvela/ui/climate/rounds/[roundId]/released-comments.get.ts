import { commentInputs, releasedComments } from '../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate_results.read', input: commentInputs.round, operation: releasedComments });
