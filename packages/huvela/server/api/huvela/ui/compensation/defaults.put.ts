import { compensationSettingsInput, saveCompensationSettings } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.compensation.configure', input: compensationSettingsInput, operation: saveCompensationSettings });
