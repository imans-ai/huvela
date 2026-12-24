import { z } from 'zod';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { myAdmissions } from '../../../../kernel/questionnaire';

/** GET /api/huvela/ui/questionnaire/admissions — the viewer's Questionnaires waiting for an answer. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({}),
  operation: myAdmissions,
});
