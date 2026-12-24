import { variableSearch, variableWorkspace } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.variable_pay.manage', input: variableSearch, operation: variableWorkspace });
