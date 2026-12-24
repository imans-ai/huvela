import { appointmentInputs, book } from '../../../../../areas/services';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: appointmentInputs.booking, operation: book });
