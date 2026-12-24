import { MANAGE_CHOICES, applyManageChoiceAction, manageChoiceAction } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: MANAGE_CHOICES, input: manageChoiceAction, operation: applyManageChoiceAction });
