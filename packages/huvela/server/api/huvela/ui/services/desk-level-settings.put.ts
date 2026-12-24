import { requestsInputs, setDeskLevelSettings } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.configure', input: requestsInputs.deskLevelSettingsInput, operation: setDeskLevelSettings });
