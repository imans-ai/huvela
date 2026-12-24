import { planReorganization, reorganizationsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/reorganizations — drafts a Reorganization plan; returns its preview. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: reorganizationsInputs.planInput,
  operation: planReorganization,
  status: 201,
});
