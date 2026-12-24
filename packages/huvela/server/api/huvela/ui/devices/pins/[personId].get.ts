import { devicesInputs, pinStatus } from '../../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/devices/pins/[personId] — where one worker's PIN stands. */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.personInput,
  operation: pinStatus,
});
