import { z } from 'zod';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';
import { MAX_TEXT_LENGTH, submitAnswers } from '../../../../../../kernel/questionnaire';

const value = z.union([z.number(), z.string().max(MAX_TEXT_LENGTH), z.array(z.string().max(100)).max(100), z.null()]);

/** POST /api/huvela/ui/questionnaire/admissions/[admissionId]/answers — the viewer answers, once. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({ admissionId: Id.schema, answers: z.record(z.string().max(100), value) }),
  operation: submitAnswers,
  status: 201,
});
