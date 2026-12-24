import { defineHuvelaRoute } from '../../../../kernel/http';
import { surveysInputs, templates } from '../../../../areas/climate';

/** GET /api/huvela/ui/climate/templates — the shipped Survey templates. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: surveysInputs.empty,
  operation: templates,
});
