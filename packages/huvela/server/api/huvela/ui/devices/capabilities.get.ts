import { deviceCapabilities, devicesInputs } from '../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/devices/capabilities — the registered Device Capabilities, for the enrolment form. */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.noInput,
  operation: deviceCapabilities,
});
