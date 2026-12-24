import { openingsInputs, saveStages } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/openings/[id]/stages — saves the Opening's stages. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.stagesInput,
  operation: saveStages,
});
