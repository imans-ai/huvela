import { startAttempt, startAttemptInput } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.my_records', operation: startAttempt, input: startAttemptInput });
