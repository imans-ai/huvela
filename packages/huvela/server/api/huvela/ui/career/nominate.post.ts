import { nominate, nominateInput, promotionNominate } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: promotionNominate, input: nominateInput, operation: nominate });
