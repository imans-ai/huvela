import { compensationEquityInputs, recordPublication } from '../../../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.pay_equity.run', input: compensationEquityInputs.publication, operation: recordPublication });
