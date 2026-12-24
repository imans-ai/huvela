import { compensationEquityInputs, equityRuns } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.pay_equity.view', input: compensationEquityInputs.list, operation: equityRuns });
