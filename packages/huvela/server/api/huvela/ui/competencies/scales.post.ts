import { defineHuvelaRoute } from '../../../../kernel/http';
import { publishScale, competenciesInputs } from '../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/scales — publishes the next version of a scale family. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.manage',
  input: competenciesInputs.scaleInput,
  operation: publishScale,
  status: 201,
});
