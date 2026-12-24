import { possibilities, possibilitiesInput } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: possibilitiesInput, operation: possibilities });
