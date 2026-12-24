import { EXPLORE, explore, explorerQuerySchema } from '../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: EXPLORE, input: explorerQuerySchema, operation: explore });
