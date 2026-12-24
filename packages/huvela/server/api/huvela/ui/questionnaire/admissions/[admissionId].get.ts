import { z } from 'zod';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { admissionToAnswer } from '../../../../../kernel/questionnaire';

/** GET /api/huvela/ui/questionnaire/admissions/[admissionId] — one of the viewer's admissions, to answer. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({ admissionId: Id.schema }),
  operation: admissionToAnswer,
});
