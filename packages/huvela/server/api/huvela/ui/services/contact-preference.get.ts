import { myContactPreference, offerInputs } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: offerInputs.overlaysQuery, operation: myContactPreference });
