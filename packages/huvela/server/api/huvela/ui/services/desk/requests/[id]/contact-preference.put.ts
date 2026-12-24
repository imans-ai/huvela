import { deskInputs, setContactPreference } from '../../../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: deskInputs.agentContactPreferenceInput, operation: setContactPreference });
