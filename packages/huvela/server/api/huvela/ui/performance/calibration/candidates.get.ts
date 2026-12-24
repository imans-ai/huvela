import { z } from 'zod';
import { calibrationCandidates } from '../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.performance.calibrate', input: z.object({ cycleId: Id.schema.optional() }), operation: calibrationCandidates });
