import { actionPlan } from '../../../../../areas/insights';
import { actionPlansInputs } from '../../../../../kernel/action-plans';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.insights.view', input: actionPlansInputs.planQuery, operation: actionPlan });
