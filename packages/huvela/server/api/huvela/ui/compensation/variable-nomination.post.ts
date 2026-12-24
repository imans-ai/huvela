import { nominateSpot, variableNomination } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.variable_pay.nominate', input: variableNomination, operation: nominateSpot });
