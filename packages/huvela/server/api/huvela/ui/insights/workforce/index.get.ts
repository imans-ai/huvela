import { z } from 'zod';
import { WORKFORCE_VIEW, workforceBridge } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

const input = z.object({ month: LocalDate.schema, versionId: Id.schema.optional(), kind: z.enum(['organization', 'legal_entity', 'unit', 'establishment']), id: Id.schema.optional() }).transform(({ kind, id, ...rest }, ctx) => {
  if (kind === 'organization') return { ...rest, scope: { kind } };
  if (id) return { ...rest, scope: { kind, id } };
  ctx.addIssue({ code: 'custom', path: ['id'], message: 'Scope ID is required' });
  return z.NEVER;
});

export default defineHuvelaRoute({ permission: WORKFORCE_VIEW, input, operation: workforceBridge });
