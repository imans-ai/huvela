import { z } from 'zod';
import { EXPLORE, confirmDefinitionChange } from '../../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: EXPLORE, input: z.object({ id: Id.schema, definitions: z.record(z.string(), z.number().int().positive()) }).strict(),
  operation: confirmDefinitionChange,
});
