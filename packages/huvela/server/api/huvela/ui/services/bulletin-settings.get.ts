import { bulletinSettings, offerInputs } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.configure', input: offerInputs.overlaysQuery, operation: bulletinSettings });
