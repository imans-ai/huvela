import { z } from 'zod';
import { freezeOfficialFigure } from '../../../../../kernel/analytics';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.insights.view',
  input: z.object({ code: z.string().max(100), date: LocalDate.schema, scope: z.union([
    z.object({ kind: z.literal('organization') }).strict(),
    z.object({ kind: z.enum(['legal_entity', 'establishment']), id: Id.schema }).strict(),
  ]) }).strict(),
  operation: freezeOfficialFigure,
});
