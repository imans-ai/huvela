/**
 * Operation group `intake`'s part of the `recruiting` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { submitIntake } from './intake';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    await asPersona(ctx, { story, persona: 'employee', permissions: ['huvela.self.use'] }, as => submitIntake(as, {
      channel: 'referral', name: 'Nilo Exemplo', email: 'nilo.referral@example.test', agreed: true,
      note: 'Conhece a rotina de uma linha de envase.',
    }, { idempotencyKey: 'recruiting-demo-referral' }));
  },
};
