import { archiveCustomField, customFieldsInputs } from '../../../../../../kernel/custom-fields';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/custom-fields/fields/[id]/archive — archives a field; its values are kept (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.customfields.manage',
  input: customFieldsInputs.archiveFieldInput,
  operation: archiveCustomField,
});
