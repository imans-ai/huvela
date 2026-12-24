/**
 * Operation group `authorizations`'s part of the `safety` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { attestTraining, draftAuthorization, saveCriticalActivity } from './operations';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    const from = LocalDate.addDays(story.anchor, -1);
    const worker = site && story.relationships.find(row => row.establishmentId === site.id && !row.draft && row.start <= from && (!row.end || row.end >= from));
    if (!site || !worker) return;
    const until = LocalDate.addYears(from, 1);
    const { code } = await saveCriticalActivity(ctx, { code: 'demo-forklift', name: 'Operação de empilhadeira', from, medical: true, training: ['forklift'], equipment: [] });
    // The exposure seed grants this persona the Safety Professional profile for Indústria.
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.safety.authorizations_manage'] }, async (as) => {
      const draft = await draftAuthorization(as, { relationshipId: worker.id, activity: code, scope: { kind: 'establishment', ref: site.id }, from, until });
      await attestTraining(as, { id: draft.id, certificationCode: 'forklift', from, until, reference: 'Certificado externo fictício — empilhadeira' });
    });
  },
};
