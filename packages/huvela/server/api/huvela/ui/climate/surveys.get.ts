import { defineHuvelaRoute } from '../../../../kernel/http';
import { surveys, surveysInputs } from '../../../../areas/climate';

/** GET /api/huvela/ui/climate/surveys — the Surveys. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: surveysInputs.empty,
  operation: surveys,
});
