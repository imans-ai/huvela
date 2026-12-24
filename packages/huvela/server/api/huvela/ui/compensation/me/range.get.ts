import { defineHuvelaRoute } from '../../../../../kernel/http';
import { myRange, compensationStructuresInputs } from '../../../../../areas/compensation';

/** GET /api/huvela/ui/compensation/me/range — my range where its structure shares it with me (the section of My pay). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: compensationStructuresInputs.onQuery,
  operation: myRange,
});
