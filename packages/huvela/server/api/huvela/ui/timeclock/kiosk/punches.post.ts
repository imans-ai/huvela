import { kioskInputs, punchAtKiosk } from '../../../../../areas/timeclock';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: kioskInputs.punch, operation: punchAtKiosk });
