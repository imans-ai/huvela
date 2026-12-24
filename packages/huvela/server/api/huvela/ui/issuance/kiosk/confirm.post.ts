import { confirmIssuance, kioskInputs } from '../../../../../areas/issuance';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: kioskInputs.confirm, operation: confirmIssuance, noStore: true });
