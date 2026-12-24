/**
 * The quota indicator: `quotaStatus(ctx, { legalEntityId, date })` answers through the pack port,
 * as an indicator with its counting base shown; it is a read, never a filing. No pack has a
 * validated rule yet, so it answers `unsupported` (as a country without a pack does).
 */
import { defineQuery } from '../../../kernel/http';
import { covers } from '../../../kernel/access';
import { relationshipsIn, spine } from '../../people';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { OBLIGATIONS_VIEW, requirePermission } from '../register/kinds';
import { definitionsPortOf } from './definitions';
import type { QuotaStatus } from './ports';

export const quotaStatus = defineQuery('obligations.quotaStatus', async (ctx, input: { legalEntityId: Id; date: LocalDate }): Promise<QuotaStatus> => {
  requirePermission(ctx, OBLIGATIONS_VIEW);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const date = LocalDate.parse(input.date);
  const port = definitionsPortOf(entity, date);
  if (!port || !await covers(ctx, { capability: OBLIGATIONS_VIEW, scope: { legalEntityIds: [entity.id] }, classes: ['protected'] })) return { status: 'unsupported' };
  const relationships = await relationshipsIn(ctx, { legalEntityIds: [entity.id], on: date, reader: 'organization' });
  const population = await spine(ctx, { relationshipIds: relationships.map(row => row.id), asOf: date });
  const counts = new Map<string, { establishmentId: string; employeeBase: number; apprentices: number }>();
  let employeeBase = 0;
  let unassigned = 0;
  for (const row of population) {
    const employee = row.values.kind === 'employee';
    const apprentice = row.values.kind === 'apprentice';
    if (!employee && !apprentice) continue;
    if (employee) employeeBase++;
    if (!row.establishmentId) {
      unassigned++;
      continue;
    }
    const count = counts.get(row.establishmentId) ?? { establishmentId: row.establishmentId, employeeBase: 0, apprentices: 0 };
    if (employee) count.employeeBase++;
    if (apprentice) count.apprentices++;
    counts.set(row.establishmentId, count);
  }
  return port.quotaStatus({ date, employeeBase, establishments: [...counts.values()], unassigned });
});
