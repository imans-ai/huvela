import { saveItem, saveItemInput } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.manage', input: saveItemInput, operation: saveItem });
