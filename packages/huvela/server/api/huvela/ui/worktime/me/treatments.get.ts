import { myTreatments, treatmentInputSchemas } from '../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/worktime/me/treatments — my Treatment Requests, Declared Time and Contests. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: treatmentInputSchemas.myTreatmentsInput,
  operation: myTreatments,
});
