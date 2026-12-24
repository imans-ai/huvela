import { z } from 'zod';
import { SUGGESTION_TOPICS, submitSuggestion } from '../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({ text: z.string(), topic: z.enum(SUGGESTION_TOPICS).optional() }).strict(), operation: submitSuggestion });
