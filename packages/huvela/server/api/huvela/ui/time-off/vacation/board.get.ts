import { programmingBoard, programmingInputs } from '../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/time-off/vacation/board — the programming board of a Legal Entity or unit. */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.view',
  input: programmingInputs.withLens(programmingInputs.boardShape, 'hr'),
  operation: programmingBoard,
});
