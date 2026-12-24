import { customFieldsInputs, listCustomFields } from '../../../../kernel/custom-fields';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/custom-fields/fields — every Extensible Entity with its Custom Fields, and the choices a new field offers. */
export default defineHuvelaRoute({
  permission: 'huvela.customfields.view',
  input: customFieldsInputs.fieldsQuery,
  operation: listCustomFields,
});
