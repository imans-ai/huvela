import { defineHuvelaRoute } from '../../../../kernel/http';
import { accessInputs, openBreakGlass } from '../../../../kernel/access';

/** POST /api/huvela/ui/access/break-glass — opens a short, reasoned Grant to oneself. */
export default defineHuvelaRoute({
  permission: 'huvela.access.break_glass',
  input: accessInputs.breakGlassInput,
  operation: openBreakGlass,
  status: 201,
});
