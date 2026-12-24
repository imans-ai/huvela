import { defineHuvelaRoute } from '../../../../../kernel/http';
import { developmentInputs, draftPlan } from '../../../../../areas/performance';

/** POST /api/huvela/ui/performance/development/plans — drafts a Development Plan for oneself or a report. */
export default defineHuvelaRoute({
  permission: 'huvela.performance.participate',
  input: developmentInputs.draftInput,
  operation: draftPlan,
});
