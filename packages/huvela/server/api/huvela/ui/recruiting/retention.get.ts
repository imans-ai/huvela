import { configurationInputs, retentionPeriods } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/recruiting/retention — the retention periods of recruiting's activities at a Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: configurationInputs.legalEntityInput,
  operation: retentionPeriods,
});
