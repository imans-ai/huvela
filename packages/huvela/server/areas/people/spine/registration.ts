/**
 * Registration of operation group `spine` of the `people` area, called once from its composition
 * file: the spine follows every write to the Timelines it is derived from, inside the writing
 * transaction.
 *
 * Each write to a relationship's status, contract terms, work setting, assignment or Cost
 * Allocation marks the relationship; before the outermost command commits, the marked
 * relationships are rebuilt once each, whatever wrote them (a Movement, a Correction, a
 * confirmation, a Reorganization, an Import Run). A cancellation changes no Timeline: the spine
 * reads only confirmed relationships, so a cancelled one drops out without a rebuild.
 */
import { type CommandContext, defineTransactionState, registerCommitCheck } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type TimelineWrite, observeTimelineWrites } from '../../../kernel/timeline';
import { rebuildSpine } from './derive';

/** The Timelines the spine is derived from. */
const SOURCES = new Set(['people.relationship_status', 'people.contract_terms', 'people.work_setting', 'people.assignment', 'people.cost_allocation']);

const marked = defineTransactionState('people.spine.marked', () => new Set<Id>());

async function mark(ctx: CommandContext, write: TimelineWrite): Promise<void> {
  if (SOURCES.has(write.timeline)) marked.of(ctx).add(write.subjectId);
}

/**
 * Rebuilds now the relationships the transaction marked so far, instead of before the commit: for
 * a long command (the demo load) whose later steps read the spine.
 */
export async function rebuildMarked(ctx: CommandContext): Promise<void> {
  const ids = marked.of(ctx);
  if (ids.size === 0) return;
  const relationshipIds = [...ids];
  ids.clear();
  await rebuildSpine(ctx, { relationshipIds });
}

/** Follows the Timelines from now on; returns the undo, for tests. */
export function registerPeopleSpine(): () => void {
  const observing = observeTimelineWrites('people.spine', mark);
  const checking = registerCommitCheck('people.spine', rebuildMarked);
  return () => {
    observing();
    checking();
  };
}
