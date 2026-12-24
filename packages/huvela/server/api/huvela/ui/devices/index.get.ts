import { devices, devicesInputs } from '../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/devices — the Organization's Devices, active ones unless `includeRevoked=true`. */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.listQuery,
  operation: devices,
});
