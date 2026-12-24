/**
 * How people are named on intranet screens: bylines and Space owners.
 *
 * - A current worker by their everyday name.
 * - Someone whose last relationship ended by their initials, with no badge: the departure is not
 *   broadcast, and the name is not shown in full once they left.
 * - Someone a Visibility Restriction hides from this viewer as "a colleague" (`restricted`), with
 *   no name at all (the people area's name veil).
 */
import { personNames } from '../../people';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { intranetToday } from './kinds';

/** A person as a screen shows them. */
export interface PersonLabel {
  readonly personId: Id;
  /** `null` when the person is `restricted`. */
  readonly name: string | null;
  readonly standing: 'current' | 'former' | 'restricted';
}

/** The labels of some Persons for the viewer, by id. */
export async function personLabels(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, PersonLabel>> {
  const ids = [...new Set(personIds)];
  const labels = new Map<Id, PersonLabel>();
  if (ids.length === 0) return labels;
  const on = intranetToday(ctx);
  const veiled = await personNames(ctx, { ids, purpose: 'everyday' });
  const restricted = new Set(veiled.restricted);
  const former: Id[] = [];
  for (const personId of ids) {
    if (restricted.has(personId)) continue;
    if ((await people(ctx).relationshipsOf(ctx, { personId, on })).length === 0) former.push(personId);
  }
  const everyday = await people(ctx).displayNames(ctx, { personIds: ids.filter(id => !restricted.has(id)), purpose: 'everyday' });
  const initials = former.length > 0 ? await people(ctx).displayNames(ctx, { personIds: former, purpose: 'initials' }) : new Map<Id, string>();
  for (const personId of ids) {
    if (restricted.has(personId)) {
      labels.set(personId, { personId, name: null, standing: 'restricted' });
      continue;
    }
    if (former.includes(personId)) {
      labels.set(personId, { personId, name: initials.get(personId) ?? null, standing: 'former' });
      continue;
    }
    labels.set(personId, { personId, name: veiled.names[personId] ?? everyday.get(personId) ?? null, standing: 'current' });
  }
  return labels;
}
