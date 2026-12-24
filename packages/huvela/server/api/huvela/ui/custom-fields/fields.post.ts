import { createCustomField, customFieldsInputs } from '../../../../kernel/custom-fields';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/custom-fields/fields — defines a Custom Field on an Extensible Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.customfields.manage',
  input: customFieldsInputs.fieldInput,
  operation: createCustomField,
  status: 201,
});
