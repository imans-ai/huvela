import { type DemoStory, asPersona, at } from '../../demo';
import type { CommandContext } from '../http';
import { seedCompositionReleases } from './composition-releases';
import { discoverWorkforceBaseline } from './index';
import { logEvaluation, logReleased } from './query-log';

export const demo = {
  dependsOn: ['people'],
  async seed(ctx: CommandContext, story: DemoStory) {
    await discoverWorkforceBaseline(ctx, undefined);
    await seedCompositionReleases(ctx, story.anchor);
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.insights.view'] }, async (owner) => {
      const referenceDate = story.date({ days: -7 });
      const scope = { kind: 'organization' } as const;
      const metric = { metric: 'people.headcount', period: { from: referenceDate, to: referenceDate }, granularity: 'total', scope } as const;
      await at(owner, story.date({ days: -5 }), past => logEvaluation(past, 'evaluate', metric));
      await at(owner, story.date({ days: -3 }), past => logReleased(past, { code: 'analytics.composition', scope, referenceDate, cells: [{ state: 'value' }, { state: 'suppressed' }] }));
      await at(owner, story.date({ days: -1 }), past => logEvaluation(past, 'refusal', { ...metric, metric: 'people.turnover_rate' }));
    });
  },
};
