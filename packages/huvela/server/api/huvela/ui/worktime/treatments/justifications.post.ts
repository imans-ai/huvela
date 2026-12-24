import { justifyInBulk, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/worktime/treatments/justifications — a time specialist justifies many days and people at once, applied with the note as its reason. */
export default defineHuvelaRoute({
  permission: 'huvela.time.treat',
  input: treatmentInputSchemas.bulkJustificationInput,
  operation: justifyInBulk,
  status: 201,
});
