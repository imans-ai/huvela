import { withdrawReorganization, reorganizationsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/reorganizations/[reorganizationId]/withdraw — withdraws a draft or submitted plan (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: reorganizationsInputs.reasonInput,
  operation: withdrawReorganization,
});
