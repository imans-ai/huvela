import { appointmentInputs, saveAppointmentType } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.configure', input: appointmentInputs.type, operation: saveAppointmentType });
