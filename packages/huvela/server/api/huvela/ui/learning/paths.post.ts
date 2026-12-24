import { savePath, savePathInput } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.manage', input: savePathInput, operation: savePath });
