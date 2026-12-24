import { defineHuvelaRoute } from '../../../../../kernel/http';
import { saveShiftTemplate, arrangementsInputs } from '../../../../../areas/worktime';

/** PATCH /api/huvela/ui/worktime/templates/[id] — saves a new version of a Shift Template (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.time.configure',
  input: arrangementsInputs.shiftTemplateChange,
  operation: saveShiftTemplate,
});
