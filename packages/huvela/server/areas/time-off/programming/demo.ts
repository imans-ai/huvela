/**
 * Operation group `programming`'s part of the `time-off` area's demo, run by the area's `demo.ts`
 * in the group order. Brazilian vacation and the Manaus collective vacation are the Brazil part's
 * (`./pack-br/demo.ts`), which runs after every group; this part adds the Sales Blackout Period
 * through the group's own command (`./collective/demo.ts`).
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { seedSalesBlackout } from './collective/demo';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await seedSalesBlackout(ctx, story);
  },
};
