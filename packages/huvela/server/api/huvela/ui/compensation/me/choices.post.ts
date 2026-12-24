import { OWN_CHOICES, applyOwnChoiceAction, ownChoiceAction } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: OWN_CHOICES, input: ownChoiceAction, operation: applyOwnChoiceAction });
