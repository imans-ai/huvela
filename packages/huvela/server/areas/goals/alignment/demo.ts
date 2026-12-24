import type { DemoSeed } from '../../../demo';
import { writeLink } from './links';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const chain = ['comercial-receita', 'fabrica-refugo', 'refugo-plantas'];
    for (const [index, key] of chain.slice(0, -1).entries()) {
      const target = chain[index + 1];
      if (!target) continue;
      await writeLink(ctx, { goalId: story.id(`goals:goal:${key}`), targetGoalId: story.id(`goals:goal:${target}`), kind: 'contributes_to', primary: true }, true);
    }
    await writeLink(ctx, { goalId: story.id('goals:goal:producao-q4-turnos'), targetGoalId: story.id('goals:goal:empresa-q4-turnos'), kind: 'contributes_to', primary: true }, true);
  },
};
