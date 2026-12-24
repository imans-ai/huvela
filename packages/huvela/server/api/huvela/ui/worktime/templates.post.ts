import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveShiftTemplate, arrangementsInputs } from '../../../../areas/worktime';

/** POST /api/huvela/ui/worktime/templates — creates a Shift Template with its first version. */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: arrangementsInputs.shiftTemplateInput,
  operation: saveShiftTemplate,
  status: 201,
});
