import { recordProspectNotice, talentInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input: talentInputs.notice, operation: recordProspectNotice });
