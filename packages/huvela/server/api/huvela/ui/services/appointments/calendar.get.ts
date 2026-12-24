import { appointmentInputs, deskCalendar } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: appointmentInputs.range, operation: deskCalendar });
