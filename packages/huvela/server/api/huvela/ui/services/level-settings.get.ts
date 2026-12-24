import { requestsInputs, serviceLevelSettings } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.configure', input: requestsInputs.levelSettingsQuery, operation: serviceLevelSettings });
