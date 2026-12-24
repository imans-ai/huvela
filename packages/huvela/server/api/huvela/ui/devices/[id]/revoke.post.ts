import { devicesInputs, revokeDevice } from '../../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/devices/[id]/revoke — revokes the Device for good, with a reason (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.revokeInput,
  operation: revokeDevice,
});
