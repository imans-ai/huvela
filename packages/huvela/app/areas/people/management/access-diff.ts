/**
 * The access diff of an appointment, as `AccessDiff` draws it: what changes for the manager access
 * the change touches, before and after, and what changes for each manager whose reports change.
 * Pure: no Vue, no Nuxt.
 *
 * The server sends one entry per relationship whose manager changes on the date, with its manager
 * before and after, and only counts the entries outside the viewer's population (`hidden`). Every
 * count here is over the entries the viewer may see; the hidden ones are reported apart, never
 * spread over the managers.
 */
import type { DiffGroup } from '../../../kernel/visual';
import type { AppointmentAccessDiff, DiffManager, ManagerSource } from './types';

/** How a manager reaches a report, in the order the groups list them. */
const SOURCES: readonly ManagerSource[] = ['unit_head', 'acting', 'explicit', 'inherited'];

/** One manager whose reports change: how many of the people the change touches report to them before and after. */
export interface AccessHolder {
  /** The manager's relationship. */
  readonly key: string;
  readonly name: string | null;
  readonly before: number;
  readonly after: number;
  /** People who report to them after and did not before. */
  readonly gained: number;
  /** People who reported to them before and do not after. */
  readonly lost: number;
  /** The same counts by how they manage, for the sources either side uses. */
  readonly sources: readonly { readonly source: ManagerSource; readonly before: number; readonly after: number }[];
}

/** The manager access the change touches, over the people it touches. */
export interface AccessReach {
  /** People who have a manager before. */
  readonly before: number;
  readonly after: number;
  /** Manager and report pairs that start, summed over the managers. */
  readonly gained: number;
  readonly lost: number;
}

export interface AccessDiffView {
  readonly on: string;
  /** The people the viewer may see whose manager changes. */
  readonly people: number;
  /** Changes about people outside the viewer's population: counted, never named. */
  readonly hidden: number;
  /** Nothing changes, seen or hidden. */
  readonly empty: boolean;
  readonly reach: AccessReach;
  /** In the order the managers first appear in the diff. */
  readonly holders: readonly AccessHolder[];
  /** People with no manager before and after (`null` when nobody is without one on either side). */
  readonly unmanaged: { readonly before: number; readonly after: number } | null;
}

interface Tally {
  name: string | null;
  before: number;
  after: number;
  gained: number;
  lost: number;
  sources: Map<ManagerSource, { before: number; after: number }>;
}

/** The diff the server returns, counted for the summary and the groups. */
export function accessDiffView(diff: AppointmentAccessDiff): AccessDiffView {
  const tallies = new Map<string, Tally>();
  const tally = (manager: DiffManager): Tally => {
    const found = tallies.get(manager.relationshipId);
    if (found) {
      found.name ??= manager.name;
      return found;
    }
    const created: Tally = { name: manager.name, before: 0, after: 0, gained: 0, lost: 0, sources: new Map() };
    tallies.set(manager.relationshipId, created);
    return created;
  };
  const bySource = (entry: Tally, source: ManagerSource) => {
    const found = entry.sources.get(source);
    if (found) return found;
    const created = { before: 0, after: 0 };
    entry.sources.set(source, created);
    return created;
  };
  let unmanagedBefore = 0;
  let unmanagedAfter = 0;
  for (const change of diff.changes) {
    const was = change.before?.relationshipId ?? null;
    const is = change.after?.relationshipId ?? null;
    if (change.before) {
      const entry = tally(change.before);
      entry.before += 1;
      bySource(entry, change.before.source).before += 1;
      if (was !== is) entry.lost += 1;
    }
    else unmanagedBefore += 1;
    if (change.after) {
      const entry = tally(change.after);
      entry.after += 1;
      bySource(entry, change.after.source).after += 1;
      if (was !== is) entry.gained += 1;
    }
    else unmanagedAfter += 1;
  }
  const holders = [...tallies.entries()].map(([key, entry]): AccessHolder => ({
    key,
    name: entry.name,
    before: entry.before,
    after: entry.after,
    gained: entry.gained,
    lost: entry.lost,
    sources: SOURCES.flatMap((source) => {
      const counts = entry.sources.get(source);
      return counts ? [{ source, before: counts.before, after: counts.after }] : [];
    }),
  }));
  const people = diff.changes.length;
  return {
    on: diff.on,
    people,
    hidden: diff.hidden,
    empty: people === 0 && diff.hidden === 0,
    reach: {
      before: people - unmanagedBefore,
      after: people - unmanagedAfter,
      gained: holders.reduce((sum, holder) => sum + holder.gained, 0),
      lost: holders.reduce((sum, holder) => sum + holder.lost, 0),
    },
    holders,
    unmanaged: unmanagedBefore > 0 || unmanagedAfter > 0 ? { before: unmanagedBefore, after: unmanagedAfter } : null,
  };
}

/** The words the groups use, in the reader's language. */
export interface AccessDiffCopy {
  /** The heading of a manager's group. */
  holder(holder: AccessHolder): string;
  /** The heading of the group of people left without a manager, or given one. */
  readonly unmanaged: string;
  /** The label of a row: how the manager reaches the people. */
  source(source: ManagerSource): string;
  /** The label of the row of the people without a manager. */
  readonly people: string;
  /** A count of people, as a value. */
  count(count: number): string;
}

/** One `DiffPane` group per manager whose reports change, then the people without a manager. */
export function holderGroups(view: AccessDiffView, copy: AccessDiffCopy): DiffGroup[] {
  const groups: DiffGroup[] = view.holders.map(holder => ({
    key: holder.key,
    label: copy.holder(holder),
    rows: holder.sources.map(row => ({
      label: copy.source(row.source),
      before: copy.count(row.before),
      after: copy.count(row.after),
      changed: row.before !== row.after,
    })),
  }));
  if (view.unmanaged) {
    groups.push({
      key: 'unmanaged',
      label: copy.unmanaged,
      rows: [{ label: copy.people, before: copy.count(view.unmanaged.before), after: copy.count(view.unmanaged.after), changed: view.unmanaged.before !== view.unmanaged.after }],
    });
  }
  return groups;
}
