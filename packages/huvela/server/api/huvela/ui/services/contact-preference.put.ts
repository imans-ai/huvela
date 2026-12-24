import { deskInputs, setContactPreference } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: deskInputs.contactPreferenceInput, operation: setContactPreference });
