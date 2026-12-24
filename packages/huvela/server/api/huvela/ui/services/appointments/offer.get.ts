import { appointmentInputs, appointmentOffer } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: appointmentInputs.empty, operation: appointmentOffer });
