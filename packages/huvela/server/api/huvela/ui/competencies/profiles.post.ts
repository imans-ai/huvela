import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveProfileRows, competenciesInputs } from '../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/profiles — saves one scope's expected levels from a date (send `If-Match` when the profile exists). */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.manage',
  input: competenciesInputs.profileRowsInput,
  operation: saveProfileRows,
});
