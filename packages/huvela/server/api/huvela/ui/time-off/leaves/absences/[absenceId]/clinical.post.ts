import { leavesInputs, recordClinicalDetails } from '../../../../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

/** POST /api/huvela/ui/time-off/leaves/absences/[absenceId]/clinical — records the diagnosis code with the patient's authorisation, or clears it (clinical access only). */
export default defineHuvelaRoute({
  permission: 'huvela.time_off.certificates_review',
  input: leavesInputs.clinicalInput,
  operation: recordClinicalDetails,
});
