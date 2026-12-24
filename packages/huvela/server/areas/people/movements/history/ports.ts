/**
 * Ports declared by operation group `movements/history` of the `people` area. Re-exported by the
 * area's `ports.ts`.
 *
 * - History contributors (`people.historyContributors`): another group or area adds entries to a
 *   relationship's career history (pay changes from compensation, an imported row labelled as
 *   migrated, a completed training). Each entry carries a Data Class, an audience floor and a title
 *   that is safe at that floor; the contributor enforces its own access before returning entries,
 *   and this group filters again by audience and by the classes the viewer reads about the
 *   relationship. Registered from composition files; `register*` returns its unregistration, for
 *   tests.
 */
import type { DataClass } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import type { Audience } from './domain/audience';

export { AUDIENCES } from './domain/audience';
export type { Audience } from './domain/audience';

/** One entry a contributor adds to the career history. */
export interface ContributedEntry {
  /** Unique within the contributor. */
  readonly id: string;
  readonly relationshipId: Id;
  /** The day it took effect. */
  readonly date: LocalDate;
  readonly dataClass: DataClass;
  /** The lowest audience that may see it (`manager` < `self` < `hr`). */
  readonly floor: Audience;
  /** Its title, safe to show at its floor (never an amount below `hr` unless the class allows it). */
  readonly titleKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
  /** Loaded by an Import Run rather than decided by a Movement. */
  readonly migrated?: boolean;
}

export interface HistoryContributor {
  /** `<group or area>.<name>`. */
  readonly id: string;
  entries(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly audience: Audience }): Promise<readonly ContributedEntry[]>;
}

const contributors = new Map<string, HistoryContributor>();

/** Registers a history contributor, from the contributing module's composition file. */
export function registerHistoryContributor(contributor: HistoryContributor): () => void {
  const taken = contributors.get(contributor.id);
  if (taken && taken !== contributor) throw new TypeError(`History contributor ${contributor.id} is registered twice`);
  contributors.set(contributor.id, contributor);
  return () => {
    if (contributors.get(contributor.id) === contributor) contributors.delete(contributor.id);
  };
}

export const historyContributors = (): readonly HistoryContributor[] => [...contributors.values()];
