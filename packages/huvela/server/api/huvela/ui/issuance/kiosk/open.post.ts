import { kioskInputs, kioskIssuances } from '../../../../../areas/issuance';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: kioskInputs.worker, operation: kioskIssuances, noStore: true });
