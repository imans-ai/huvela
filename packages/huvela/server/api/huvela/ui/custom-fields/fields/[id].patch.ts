import { changeCustomField, customFieldsInputs } from '../../../../../kernel/custom-fields';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** PATCH /api/huvela/ui/custom-fields/fields/[id] — relabels a field and adds or retires options (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.customfields.manage',
  input: customFieldsInputs.changeFieldInput,
  operation: changeCustomField,
});
