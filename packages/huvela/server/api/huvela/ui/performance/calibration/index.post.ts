import { calibrationInputs, updateCalibration } from '../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.calibrate', input: calibrationInputs.update, operation: updateCalibration });
