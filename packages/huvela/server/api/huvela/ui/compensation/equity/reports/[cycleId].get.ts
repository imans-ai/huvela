import { compensationEquityInputs, reportCycle } from '../../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.pay_equity.run', input: compensationEquityInputs.cycle, operation: reportCycle });
