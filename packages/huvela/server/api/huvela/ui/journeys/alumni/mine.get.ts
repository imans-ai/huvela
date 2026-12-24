import { z } from 'zod';
import { formerPortal } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.alumni.participate', input: z.object({}), operation: formerPortal });
