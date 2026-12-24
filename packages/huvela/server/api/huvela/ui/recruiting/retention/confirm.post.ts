import { configurationInputs, confirmRetentionPeriods } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/retention/confirm — confirms those periods at a Legal Entity. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: configurationInputs.legalEntityInput,
  operation: confirmRetentionPeriods,
});
