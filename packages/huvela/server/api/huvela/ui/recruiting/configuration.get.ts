import { configurationInputs, recruitingConfiguration } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/configuration — the settings, Pipeline Templates and close reasons. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.view',
  input: configurationInputs.nothing,
  operation: recruitingConfiguration,
});
