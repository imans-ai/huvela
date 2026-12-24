import { z } from 'zod';
import { openCalibrationChange } from '../../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.performance.participate', input: z.object({ reviewId: Id.schema }), operation: openCalibrationChange });
