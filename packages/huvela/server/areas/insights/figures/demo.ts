/**
 * Operation group `figures`'s part of the `insights` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { freezeOfficialFigure, officialFigures } from '../../../kernel/analytics';
import type { CommandContext } from '../../../kernel/http';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: ['huvela.obligations.view'] }, async (owner) => {
      const quota = (await officialFigures(owner, { date: story.anchor })).find(figure => figure.code === 'obligations.disability_quota');
      if (quota) await freezeOfficialFigure(owner, { code: quota.code, scope: quota.scope, date: quota.date });
    });
  },
};
