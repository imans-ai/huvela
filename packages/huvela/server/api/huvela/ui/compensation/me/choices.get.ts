import { z } from 'zod';
import { OWN_CHOICES, myChoices } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: OWN_CHOICES, input: z.strictObject({}), operation: myChoices });
