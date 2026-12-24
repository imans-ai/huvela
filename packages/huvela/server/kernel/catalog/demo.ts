/**
 * The `catalog` kernel module's facts in the shared demo story, through its entry point: the
 * example kind `people.education_level` mixes the packs' Official Items (eSocial's table for the
 * Brazilian companies, ISCED for the Lisbon one) with the group's own items: a technical course and
 * an executive MBA mapped to the eSocial codes they stand for, a coding bootcamp left unmapped (so
 * it is offered only to the Lisbon company), and an adult-education item retired last year. Read by
 * `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed } from '../../demo';
import { addCatalogItem, deactivateCatalogItem, educationLevel } from '.';

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    const since = story.date({ years: -3 });
    const kind = educationLevel.key;
    await addCatalogItem(ctx, {
      kind,
      code: 'tecnico',
      labels: { 'pt-br': 'Curso técnico de nível médio', 'en': 'Upper-secondary technical course', 'es': 'Curso técnico de nivel medio' },
      activeFrom: since,
      mapping: { pack: 'br', code: '07' },
    });
    await addCatalogItem(ctx, {
      kind,
      code: 'mba',
      labels: { 'pt-br': 'MBA executivo', 'en': 'Executive MBA', 'es': 'MBA ejecutivo' },
      activeFrom: since,
      mapping: { pack: 'br', code: '10' },
    });
    await addCatalogItem(ctx, {
      kind,
      code: 'bootcamp',
      labels: { 'pt-br': 'Bootcamp de programação', 'en': 'Coding bootcamp', 'es': 'Bootcamp de programación' },
      activeFrom: since,
    });
    const retired = await addCatalogItem(ctx, {
      kind,
      code: 'supletivo',
      labels: { 'pt-br': 'Supletivo (EJA)', 'en': 'Adult secondary education', 'es': 'Educación secundaria para adultos' },
      activeFrom: since,
      mapping: { pack: 'br', code: '05' },
    });
    await deactivateCatalogItem(ctx, { id: retired.id!, from: story.date({ years: -1 }) });
  },
};
