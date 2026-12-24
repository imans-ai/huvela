import { defineHuvelaRoute } from '../../../../kernel/http';
import { profiles, competenciesInputs } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/profiles — the expected levels of every scope on a date. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.view',
  input: competenciesInputs.profilesQuery,
  operation: profiles,
});
