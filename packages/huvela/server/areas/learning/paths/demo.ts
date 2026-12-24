import { type DemoSeed, asPersona } from '../../../demo';
import { deterministicId } from '../../../kernel/ids';
import { catalogue } from '../catalogue';
import { assign } from '../delivery';
import { publishPathVersion, savePath } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const items = new Map((await catalogue(ctx, {})).map(row => [row.code, row.id]));
    const role = story.job('job:production-operator').id;
    for (const [code, title, order, required] of [
      ['operator_onboarding', 'Integração para operadores de produção', 'ordered', ['plant_induction', 'quality']],
      ['shift_leadership', 'Preparação para liderar um turno', 'free', ['shift_leadership', 'feedback']],
    ] as const) {
      const steps = required.map(key => ({ key, required: true, target: { kind: 'item' as const, id: items.get(key)! } }));
      const row = await savePath(ctx, { code, definition: { title, order, steps, relevantTo: [{ kind: 'job', id: role }] } });
      await publishPathVersion(ctx, { pathId: row.id });
      if (order === 'ordered') {
        const relationshipId = story.relationship('relationship:recent-hire-on-trial').id;
        await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.learning.manage'] }, as => assign(as, {
          relationshipId, target: { kind: 'path', id: row.id }, origin: 'administrator',
          originRef: deterministicId(relationshipId, 'demo:learning:onboarding'), dueOn: story.date({ days: 7 }),
        }));
      }
    }
  },
};
