/**
 * The order of the matching queue and where it moves after a decision: files that still need a
 * person first (quarantined, then proposed), then the decided ones, each group by file name. Pure,
 * tested under `test/client/`.
 */
import type { MatchRow, MatchState } from './types';

const RANK: Record<MatchState, number> = { quarantined: 0, proposed: 1, confirmed: 2, dismissed: 3 };

/** Files that still wait for a person's decision. */
export const isOpen = (match: Pick<MatchRow, 'state'>): boolean => match.state === 'quarantined' || match.state === 'proposed';

export function queueOrder<M extends Pick<MatchRow, 'state' | 'fileName'>>(matches: readonly M[]): M[] {
  return [...matches].sort((a, b) => RANK[a.state] - RANK[b.state] || a.fileName.localeCompare(b.fileName));
}

/**
 * The file to show after `currentId` was decided: the next open file after it in the queue, else
 * the first open one, else the current one, else the first file. `null` for an empty queue.
 */
export function nextInQueue<M extends Pick<MatchRow, 'id' | 'state' | 'fileName'>>(matches: readonly M[], currentId: string | null): string | null {
  const ordered = queueOrder(matches);
  const at = ordered.findIndex(match => match.id === currentId);
  const after = ordered.slice(at + 1).find(isOpen) ?? ordered.find(match => isOpen(match) && match.id !== currentId);
  return after?.id ?? (at >= 0 ? currentId : ordered[0]?.id ?? null);
}

/** How many files of each state, for the queue's summary line. */
export function queueCounts(matches: readonly Pick<MatchRow, 'state'>[]): Record<MatchState, number> {
  const counts: Record<MatchState, number> = { quarantined: 0, proposed: 0, confirmed: 0, dismissed: 0 };
  for (const match of matches) counts[match.state] += 1;
  return counts;
}
