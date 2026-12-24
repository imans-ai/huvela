import { inviteToPool, talentInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input: talentInputs.invite, operation: inviteToPool });
