/**
 * Operation group `spine`'s part of the `people` area's demo. The spine is derived: every
 * relationship the other parts hired, moved, corrected, terminated or imported is rebuilt from its
 * Timelines by the group's own rule. The demo load is one command, so this part, last in the area's
 * order, rebuilds what the earlier parts marked at once, so that the seeds of later modules
 * (insights' boards and the Workforce Baseline) read a current spine.
 */
import type { CommandContext } from '../../../kernel/http';
import { rebuildMarked } from './registration';

export const demo = {
  async seed(ctx: CommandContext): Promise<void> {
    await rebuildMarked(ctx);
  },
};
