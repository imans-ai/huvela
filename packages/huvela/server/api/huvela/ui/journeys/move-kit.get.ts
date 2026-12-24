import { z } from 'zod';
import { moveKit } from '../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.journeys.view', input: z.object({ journeyId: Id.schema }), operation: moveKit });
