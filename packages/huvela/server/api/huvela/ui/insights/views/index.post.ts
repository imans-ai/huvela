import { z } from 'zod';
import { EXPLORE, explorerQuerySchema, saveView } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: EXPLORE,
  input: z.object({ id: Id.schema.optional(), title: z.string().trim().min(1).max(120), query: explorerQuerySchema }).strict(),
  operation: saveView,
});
