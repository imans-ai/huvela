/**
 * The people answer to `org.usage` for Positions (ADR 0016 item 1): how many relationships an
 * Assignment still places in a Position on or after a date, so `org` refuses to close it. Read from
 * the same holdings `org.positionHolders` answers with. Registered from the group's composition
 * file with `registerOrgUsage`.
 */
import type { UsageAnswer } from '../../../org';
import type { Id } from '../../../../kernel/ids';
import { positionHoldersAnswer } from './holders';

const KEY = 'huvela.people.relationships_positions.usage';

export const positionHolderUsage: UsageAnswer = async (ctx, { subject, ids, after }) => {
  if (subject !== 'position' || ids.length === 0) return [];
  const holdings = await positionHoldersAnswer.holdings(ctx, { positionIds: ids, from: after });
  const counted = new Map<Id, Set<Id>>();
  for (const holding of holdings) counted.set(holding.positionId, (counted.get(holding.positionId) ?? new Set()).add(holding.relationshipId));
  return [...counted].map(([id, relationships]) => ({ id, labelKey: `${KEY}.holders`, count: relationships.size }));
};
