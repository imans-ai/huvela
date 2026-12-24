import { protectedRecordOf, protectedInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** GET /api/huvela/ui/people/persons/[personId]/protected — the "Statutory and quota" tab: Statutory Declarations and Quota Eligibility (needs `protected`). */
export default defineHuvelaRoute({
  permission: 'huvela.protected.read',
  input: protectedInputs.personQuery,
  operation: protectedRecordOf,
});
