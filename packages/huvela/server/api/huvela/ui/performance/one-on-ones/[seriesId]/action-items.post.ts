import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { meetingsInputs, saveActionItem } from '../../../../../../areas/performance';

/** POST /api/huvela/ui/performance/one-on-ones/[seriesId]/action-items — adds or changes an action item (send If-Match to change one). */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: meetingsInputs.actionItemInput,
  operation: saveActionItem,
});
