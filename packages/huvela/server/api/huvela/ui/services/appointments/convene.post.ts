import { appointmentInputs, convene } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: appointmentInputs.booking.omit({ ownerRef: true }), operation: convene });
