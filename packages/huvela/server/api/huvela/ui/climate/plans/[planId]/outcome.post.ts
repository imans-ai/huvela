import { climatePlansInputs, recordOutcome } from '../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: climatePlansInputs.outcome, operation: recordOutcome });
