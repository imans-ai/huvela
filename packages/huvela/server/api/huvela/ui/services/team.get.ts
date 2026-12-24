import { offerInputs, teamStatus } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.team.use', input: offerInputs.catalogQuery, operation: teamStatus });
