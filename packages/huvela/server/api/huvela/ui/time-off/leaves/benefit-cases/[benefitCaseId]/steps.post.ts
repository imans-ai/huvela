import { leavesInputs, recordBenefitStep } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/benefit-cases/[benefitCaseId]/steps — records the next step of a Benefit Case and re-treats the absence (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.manage',
  input: leavesInputs.benefitStepInput,
  operation: recordBenefitStep,
});
