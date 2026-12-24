import { evaluationInputs, recruitingInterviews } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.view', input: evaluationInputs.nothing, operation: recruitingInterviews });
