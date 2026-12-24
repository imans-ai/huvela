import { completenessInputs, liftExemption } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/exemptions/[exemptionId]/lift — lifts a Requirement Exemption, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: completenessInputs.liftInput,
  operation: liftExemption,
});
