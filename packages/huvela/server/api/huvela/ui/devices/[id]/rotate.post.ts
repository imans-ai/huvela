import { devicesInputs, rotateDevice } from '../../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/devices/[id]/rotate — a new credential for the Device, answered this once (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.rotateInput,
  operation: rotateDevice,
});
