/**
 * Operation group `deliveries`'s part of the `insights` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import { scheduleDelivery } from './index';
import { EXPLORE, views } from '../explorer';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    await asPersona(ctx, { story, persona: 'administrator', permissions: [EXPLORE, 'huvela.insights.view'] }, async (owner) => {
      const saved = (await views(owner, {})).views.find(item => item.owned && item.title === 'Quadro de pessoal no fechamento');
      if (!saved) return;
      await scheduleDelivery(owner, { viewId: saved.id, cadence: 'month', recipientUserIds: ['administrator', 'hr_generalist'].map(key => `${PERSONA_USER_PREFIX}${key}`) });
    });
  },
};
