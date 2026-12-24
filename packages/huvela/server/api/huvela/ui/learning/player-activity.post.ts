import { playerActivityInput, recordActivity } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.my_records', operation: recordActivity, input: playerActivityInput });
