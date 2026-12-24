import { customFieldsInputs, setCustomFieldValue } from '../../../../kernel/custom-fields';
import { defineHuvelaRoute } from '../../../../kernel/http';

/**
 * POST /api/huvela/ui/custom-fields/values — sets a Custom Field value on a record. Any session that
 * uses Huvela may ask; the entity's write capability and the access module decide whether it may.
 */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: customFieldsInputs.setValueInput,
  operation: setCustomFieldValue,
});
