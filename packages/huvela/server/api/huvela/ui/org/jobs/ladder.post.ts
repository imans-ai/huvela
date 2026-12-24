import { defineHuvelaRoute } from '../../../../../kernel/http';
import { generateLadder, orgStructureInputs } from '../../../../../areas/org';

/** POST /api/huvela/ui/org/jobs/ladder — drafts one Job per level of a family, all or none. */
export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: orgStructureInputs.ladderInput,
  operation: generateLadder,
  status: 201,
});
