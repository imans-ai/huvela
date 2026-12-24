import { custodyInput, recordCustody } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.configure', input: custodyInput, operation: recordCustody });
