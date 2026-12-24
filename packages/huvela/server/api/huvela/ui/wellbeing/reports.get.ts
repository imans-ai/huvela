import { providerReports, wellbeingInputs } from '../../../../areas/wellbeing';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.wellbeing.reports', input: wellbeingInputs.programme, operation: providerReports });
