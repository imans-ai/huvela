import { manageScreen, manageScreenInput } from '../../../../areas/succession';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.succession.manage', input: manageScreenInput, operation: manageScreen });
