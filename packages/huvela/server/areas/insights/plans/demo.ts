/**
 * Operation group `plans`'s part of the `insights` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { PLANS_MANAGE, activateActionPlan, addAction, openActionPlan, recordReview } from './index';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    const ownerPersonId = story.persona('administrator').personId;
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.insights.view', PLANS_MANAGE, 'huvela.self.use'] }, async (owner) => {
      const reviewOn = LocalDate.addDays(LocalDate.startOfMonth(story.date({ months: -1 })), -1);
      const baselineEnd = LocalDate.addDays(LocalDate.startOfMonth(reviewOn), -1);
      const { planId } = await openActionPlan(owner, {
        id: story.id('insights:plans:production-turnover'), ownerPersonId, reviewOn,
        title: 'Acompanhar a rotatividade na Produção',
        finding: 'A rotatividade na Produção merece acompanhamento nos próximos fechamentos.',
        hypothesis: 'Conversas de acompanhamento no primeiro mês podem ajudar na adaptação.',
        expectedEffect: { target: 8 },
        query: { metric: 'people.turnover_rate', dimensions: [], filters: {}, granularity: 'total',
          period: { from: LocalDate.startOfMonth(baselineEnd), to: baselineEnd }, scope: { kind: 'unit', id: story.unit('unit:production').id } },
      });
      await addAction(owner, { planId, ownerPersonId, title: 'Revisar o roteiro das conversas de acompanhamento', dueOn: story.date({ days: 14 }) });
      await activateActionPlan(owner, { planId });
      await recordReview(owner, { planId, on: reviewOn, judgement: 'insufficient', observation: 'Ainda não há evidência suficiente para avaliar o efeito das conversas.' });
    });
  },
};
