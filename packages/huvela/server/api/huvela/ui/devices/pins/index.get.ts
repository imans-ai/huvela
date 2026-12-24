import { devicesInputs, searchPinPeople } from '../../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/devices/pins?text= — Persons the viewer's Grant covers whose names match, with their PIN state. */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.searchQuery,
  operation: searchPinPeople,
});
