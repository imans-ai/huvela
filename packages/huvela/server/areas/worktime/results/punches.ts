/**
 * The one place the calculation reads punches: `timeclock`'s `punches(ctx, { relationshipIds, from,
 * to })` (journal rows with attribution), by
 * local date, mapped to the core's `PunchMark`. A change of `timeclock`'s read is absorbed here.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { punches } from '../../timeclock';
import type { PunchMark } from './domain/stages';

/** The punches of many relationships whose local date falls in the range, by relationship. */
export async function punchesOf(ctx: OperationContext, input: { relationshipIds: readonly Id[]; from: LocalDate; to: LocalDate }): Promise<Map<Id, PunchMark[]>> {
  const out = new Map<Id, PunchMark[]>();
  if (input.relationshipIds.length === 0) return out;
  for (const row of await punches(ctx, { relationshipIds: input.relationshipIds, from: input.from, to: input.to })) {
    const list = out.get(row.relationshipId) ?? [];
    list.push({ journalId: row.journalId, recorderId: row.recorderId, at: row.punchedAt, direction: row.declaredDirection, annotations: row.annotations });
    out.set(row.relationshipId, list);
  }
  return out;
}
