import { z } from 'zod';
import { MANAGE_CHOICES, choiceWorkspace } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: MANAGE_CHOICES, input: z.strictObject({}), operation: choiceWorkspace });
