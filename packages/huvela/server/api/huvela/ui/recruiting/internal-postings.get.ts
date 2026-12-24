import { internalPostings, openingsInputs } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: openingsInputs.nothing, operation: internalPostings });
