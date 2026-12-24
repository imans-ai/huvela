import { offerInputs, saveBulletin } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.configure', input: offerInputs.bulletinInput, operation: saveBulletin });
