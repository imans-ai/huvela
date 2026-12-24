import { kioskInputs, servicesKiosk } from '../../../../../areas/services';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: kioskInputs.worker, operation: servicesKiosk.open, noStore: true });
