import { candidaciesInputs, poolTalentProfile } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.talent_search', input: candidaciesInputs.byPerson, operation: poolTalentProfile });
