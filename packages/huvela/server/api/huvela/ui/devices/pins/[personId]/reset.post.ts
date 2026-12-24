import { devicesInputs, resetPin } from '../../../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/devices/pins/[personId]/reset — clears the worker's PIN and locks and answers a new code, this once. */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.resetInput,
  operation: resetPin,
  status: 201,
});
