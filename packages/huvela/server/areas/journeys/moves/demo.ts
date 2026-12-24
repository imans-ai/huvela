/**
 * Operation group `moves`'s part of the `journeys` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { openChangeJourney } from './journeys';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const move = story.movements.find(item => item.key === story.cases.futureTransferToManaus);
    if (!move) return;
    await openChangeJourney(ctx, {
      kind: 'move', relationshipId: move.relationshipId, trigger: { kind: 'movement', ref: move.id },
      referenceDates: { effective_date: move.effective }, proposed: true, id: story.id('journeys:move:manaus'),
    }, move.effective);
  },
};
