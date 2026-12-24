import { capability, portFor } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { absence } from '../absences/reads';
import { findAbsence } from '../absences/rows';
import { leavesPort } from './ports';

/** The return trigger supplies only the date and exam need, never absence details. */
export async function occupationalReturnFacts(ctx: OperationContext, input: { absenceId: Id; relationshipId: Id }) {
  const row = ctx.actor.kind === 'machine' && !ctx.actor.actsAsUserId
    ? await findAbsence(ctx, input.absenceId)
    : await absence(ctx, input);
  if (row.relationshipId !== input.relationshipId) return null;
  const end = row.endsOn ?? row.expectedEnd;
  const active = row.state === 'reported' || row.state === 'confirmed';
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const required = !!end && active && !!row.category && capability(entity, leavesPort, row.startsOn).level !== 'unsupported'
    && portFor(entity, leavesPort, row.startsOn).returnExamRequired({ category: row.category, startsOn: row.startsOn, endsOn: end });
  return { date: end ? LocalDate.addDays(end, 1) : null, active, required };
}
