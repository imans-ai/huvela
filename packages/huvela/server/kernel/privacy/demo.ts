/**
 * The `privacy` kernel module's facts in the shared demo story: one Legal Hold over the terminated
 * sales representative, whose fictional labour claim keeps every record about them at their Legal
 * Entity from disposal. Placed through the module's own audited path. Read by
 * `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed } from '../../demo';
import { insertHold } from './holds';

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    const terminated = story.relationship(story.cases.terminated);
    await insertHold(ctx, {
      scope: { personId: terminated.personId, legalEntityId: terminated.legalEntityId },
      reason: 'Ação trabalhista ajuizada pelo ex-colaborador (caso fictício)',
    });
  },
};
