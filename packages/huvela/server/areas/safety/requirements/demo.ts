/**
 * Operation group `requirements`'s part of the `safety` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoSeed } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { saveRule } from './commands';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    if (!site) return;
    const from = LocalDate.addDays(story.anchor, -1);
    const predicates = [{ kind: 'establishment', values: [site.id] }] as const;
    await saveRule(ctx, { code: 'demo-ear-protection', kind: 'equipment', target: 'hearing_protection', predicates, hazards: ['02.01.001'], from });
    await saveRule(ctx, { code: 'demo-plant-induction', kind: 'training', target: 'integracao_fabrica', predicates, from });
    await saveRule(ctx, { code: 'demo-harness', kind: 'equipment', target: 'harness', predicates, from });
  },
};
