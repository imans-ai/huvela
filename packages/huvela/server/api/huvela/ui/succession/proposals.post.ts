import { proposeScreen, proposeScreenInput } from '../../../../areas/succession';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.succession.propose', input: proposeScreenInput, operation: proposeScreen });
