import { defineHuvelaRoute } from '../../../kernel/http';
import { library, competenciesInputs } from '../../../areas/competencies';

/** GET /api/huvela/ui/competencies — the library with the groups it is filed under. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: competenciesInputs.libraryQuery,
  operation: library,
});
