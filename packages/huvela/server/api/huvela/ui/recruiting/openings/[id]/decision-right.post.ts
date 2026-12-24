import { openingsInputs, saveDecisionRight } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: openingsInputs.decisionRightInput,
  operation: saveDecisionRight,
});
