import { bindKiosk, kioskInputs } from '../../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.timeclock.manage', input: kioskInputs.bind, operation: bindKiosk });
