/**
 * Operation group `registration`'s part of the `worktime` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoSeed } from '../../../demo';
import { saveProgramRegistration } from '../../timeclock';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const { legalEntityId } = story.establishment('establishment:sao-paulo');
    await saveProgramRegistration(ctx, {
      legalEntityId,
      program: 'treatment',
      details: { name: 'Tratamento de Ponto Exemplo', release: 'demo', developerKind: 'cnpj', developerNumber: '00000000000000', developerName: 'Software Exemplo', email: 'ponto@example.invalid' },
    });
  },
};
