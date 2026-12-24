import { devicesInputs, issuePinCode } from '../../../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/devices/pins/[personId]/code — the one-time code HR hands over in person, answered this once. */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.personInput,
  operation: issuePinCode,
  status: 201,
});
