import { suppressContact, talentInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input: talentInputs.suppress, operation: suppressContact });
