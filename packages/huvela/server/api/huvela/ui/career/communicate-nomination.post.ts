import { communicateNomination, nominationInput, promotionNominate } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: promotionNominate, input: nominationInput, operation: communicateNomination });
