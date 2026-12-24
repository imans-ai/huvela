import { requestsInputs, setServiceLevelSettings } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.configure', input: requestsInputs.levelSettingsInput, operation: setServiceLevelSettings });
