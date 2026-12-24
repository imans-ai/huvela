import { z } from 'zod';
import { startSuggestionBox } from '../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate.manage', input: z.object({ hrContact: z.string().optional(), ethicsAddress: z.string().optional() }), operation: startSuggestionBox });
