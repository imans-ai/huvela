/**
 * Who is away today: an assignee or a requester shows as away when one of their relationships in
 * force has a whole-day absence today, as the people area's status tells (the absence overlay
 * answers for the viewer, with no type or reason). Nothing moves because of it. A relationship the
 * people area does not hold is not away.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { statuses } from '../../people';
import { servicesToday } from '../offer/kinds';

export async function awayToday(ctx: OperationContext, personIds: readonly Id[]): Promise<Set<Id>> {
  const on = servicesToday(ctx);
  const owner = new Map<Id, Id>();
  for (const personId of new Set(personIds)) {
    for (const item of await people(ctx).relationshipsOf(ctx, { personId, on })) owner.set(item.relationshipId, personId);
  }
  const away = new Set<Id>();
  if (owner.size === 0) return away;
  const read = await statuses(ctx, { relationshipIds: [...owner.keys()], date: on }).catch(() => null);
  if (!read) return away;
  for (const [relationshipId, status] of read) {
    const personId = owner.get(relationshipId);
    if (personId && status.away !== null) away.add(personId);
  }
  return away;
}
