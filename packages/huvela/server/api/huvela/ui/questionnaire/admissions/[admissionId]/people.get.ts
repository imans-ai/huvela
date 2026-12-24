import { z } from 'zod';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';
import { admissionPeople } from '../../../../../../kernel/questionnaire';

/** GET /api/huvela/ui/questionnaire/admissions/[admissionId]/people — people the viewer may name in a Person question. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({ admissionId: Id.schema, item: z.string().max(100), text: z.string().max(100) }),
  operation: admissionPeople,
});
