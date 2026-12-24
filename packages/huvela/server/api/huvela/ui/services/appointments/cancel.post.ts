import { appointmentInputs, cancelAppointment } from '../../../../../areas/services';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: appointmentInputs.cancel, operation: cancelAppointment });
