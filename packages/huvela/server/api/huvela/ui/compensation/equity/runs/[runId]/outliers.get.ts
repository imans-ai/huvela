import { compensationEquityInputs, equityOutliers } from '../../../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.pay_equity.outliers', input: compensationEquityInputs.run, operation: equityOutliers });
