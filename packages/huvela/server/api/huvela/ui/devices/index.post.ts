import { devicesInputs, enrolDevice } from '../../../../kernel/devices';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/devices — enrols a Device and answers its credential, this once (no `Idempotency-Key`). */
export default defineHuvelaRoute({
  permission: 'huvela.devices.manage',
  input: devicesInputs.enrolInput,
  operation: enrolDevice,
  status: 201,
});
