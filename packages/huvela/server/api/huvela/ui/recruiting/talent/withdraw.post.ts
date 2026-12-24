import { talentInputs, withdrawFromPool } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input: talentInputs.withdraw, operation: withdrawFromPool });
