import { completenessInputs, exemptRequirement } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/exemptions — exempts the relationship from one completeness requirement for one purpose, with a reason and a follow-up date. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: completenessInputs.exemptInput,
  operation: exemptRequirement,
  status: 201,
});
