import { exportPlans, exportPlansInput } from '../../../../areas/succession';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.succession.export', input: exportPlansInput, operation: exportPlans, noStore: true });
