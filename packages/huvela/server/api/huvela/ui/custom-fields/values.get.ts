import { customFieldValues, customFieldsInputs } from '../../../../kernel/custom-fields';
import { defineHuvelaRoute } from '../../../../kernel/http';

/**
 * GET /api/huvela/ui/custom-fields/values — a record's Custom Field values on a date. Any session that
 * uses Huvela may ask; the entity's read capability and the access projection decide what it gets.
 */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: customFieldsInputs.valuesQuery,
  operation: customFieldValues,
});
