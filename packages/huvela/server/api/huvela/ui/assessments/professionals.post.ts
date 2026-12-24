import { defineHuvelaRoute } from '../../../../kernel/http';
import { assessmentsInputs, createProfessional } from '../../../../areas/assessments';

/** POST /api/huvela/ui/assessments/professionals — registers a Person as an assessment professional. */
export default defineHuvelaRoute({
  permission: 'huvela.assessments.manage',
  input: assessmentsInputs.professionalInput,
  operation: createProfessional,
  status: 201,
});
