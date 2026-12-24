/**
 * Operation group `equity`'s part of the `compensation` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { HuvelaError } from '../../../kernel/errors';
import { releaseRun, runAnalysis, saveAnalysis } from './analyses';
import { openReportCycle } from './reports';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    try {
      await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.pay_equity.run'] }, async (actor) => {
        await openReportCycle(actor, {
          newId: story.id('compensation:equity-report:sao-paulo'), establishmentId: story.establishment('establishment:sao-paulo').id,
          on: story.anchor, voluntary: true,
        });
      });
    }
    catch (error) {
      // A demo seeded beyond the verified calendar must not invent a statutory cycle.
      if (!HuvelaError.is(error, 'domain_rule_violated') || error.i18nKey !== 'huvela.compensation.equity.errors.dataset_unavailable') throw error;
    }
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.pay_equity.run', 'huvela.compensation.read'] }, async (actor) => {
      const spec = await saveAnalysis(actor, { legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id,
        title: 'Comparação salarial Taruvel', referenceOn: story.anchor, currency: 'BRL', reference: 'male' });
      const run = await runAnalysis(actor, { analysisVersionId: spec.versionId });
      await releaseRun(actor, { runId: run.id });
    });
  },
};
