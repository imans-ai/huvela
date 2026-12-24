import { promotionNominate, withdrawInput, withdrawNomination } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: promotionNominate, input: withdrawInput, operation: withdrawNomination });
