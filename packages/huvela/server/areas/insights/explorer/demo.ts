/**
 * Operation group `explorer`'s part of the `insights` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { EXPLORE } from './explore';
import { savePinboard, saveView } from './views';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    await asPersona(ctx, { story, persona: 'administrator', permissions: [EXPLORE] }, async (owner) => {
      const to = LocalDate.addDays(LocalDate.startOfMonth(story.anchor), -1);
      const from = LocalDate.addMonths(LocalDate.startOfMonth(to), -11);
      const common = { period: { from, to }, granularity: 'month', scope: { kind: 'organization' } } as const;
      const stock = await saveView(owner, { title: 'Quadro de pessoal no fechamento', query: { ...common, metrics: ['people.headcount'], display: 'line' } });
      const entries = await saveView(owner, { title: 'Admissões e desligamentos', query: { ...common, metrics: ['people.hires', 'people.exits'], display: 'bar' } });
      const turnover = await saveView(owner, { title: 'Rotatividade em doze meses', query: { ...common, metrics: ['people.turnover_rate'], compare: 'same_period_last_year', display: 'table' } });
      await savePinboard(owner, { title: 'Panorama do quadro de pessoal', viewIds: [stock.id, entries.id, turnover.id] });
    });
  },
};
