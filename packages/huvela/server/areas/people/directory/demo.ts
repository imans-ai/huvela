/**
 * Operation group `directory`'s part of the `people` area's demo. The whole cast is browsable
 * through the relationships the earlier parts seeded; the chart's vacant headship of Quality, the
 * acting holder in Maintenance and the dotted line from Europe Sales come from the placement and
 * management parts.
 *
 * This part adds the one Visibility Restriction of the story (`cases.visibilityRestriction`): in
 * force since forty days before the anchor, with no end, its reason written as HR would and saying
 * nothing about the person. Nothing else in the demo tells anything about them, and the chart
 * shows a placeholder where they sit. It goes through the group's own write path (audit event and
 * event included); the period starts in the past, which the command refuses, so the seed calls
 * the write after the command's checks.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { recordRestriction } from './restrictions';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const relationship = story.relationship(story.cases.visibilityRestriction);
    await recordRestriction(ctx, {
      id: story.id('directory:restriction:visibility'),
      personId: relationship.personId,
      reason: 'Medida de proteção solicitada ao RH. Detalhes com a encarregada de dados.',
      validFrom: story.date({ days: -40 }),
      validTo: null,
    });
  },
};
