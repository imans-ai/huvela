import { payEmployerInputs, saveEmployerSettings } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/pay/employer-settings — records Employer Pay Settings from a day. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payEmployerInputs.settingsInput,
  operation: saveEmployerSettings,
});
