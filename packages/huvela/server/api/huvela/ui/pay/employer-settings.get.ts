import { employerSettings, payEmployerInputs } from '../../../../areas/pay';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/pay/employer-settings — Employer Pay Settings of a Legal Entity and its Establishments. */
export default defineHuvelaRoute({
  permission: 'huvela.pay.configure',
  input: payEmployerInputs.settingsQuery,
  operation: employerSettings,
});
