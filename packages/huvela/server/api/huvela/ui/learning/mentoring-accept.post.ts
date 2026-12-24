import { acceptPair, decisionInput } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.request', input: decisionInput, operation: acceptPair });
