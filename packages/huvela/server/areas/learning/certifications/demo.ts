/**
 * Operation group `certifications`'s part of the `learning` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { records } from '../records';
import { decideRecognition, grantFromRecord, recognise, saveCertification } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.learning.view', 'huvela.learning.manage', 'huvela.learning.record', 'huvela.learning.recognise'] }, async (as) => {
      const learner = story.relationship('relationship:operator');
      const sealed = await records(as, { personId: learner.personId });
      const record = sealed.find(row => row.itemVersionId && row.sessionId);
      if (!record?.itemVersionId) return;
      await saveCertification(as, { code: 'plant_forklift', title: 'Operação de empilhadeira da fábrica', effectiveFrom: story.date({ days: -365 }), scope: 'employer',
        validity: { kind: 'duration', months: 12 }, absenceDays: 180, grants: [{ itemVersionId: record.itemVersionId, kind: 'initial' }],
      });
      for (const person of [learner, story.relationship('relationship:operator-3')]) {
        const row = (await records(as, { personId: person.personId })).find(row => row.itemVersionId === record.itemVersionId);
        if (row) await grantFromRecord(as, { recordId: row.id });
      }
      for (const [key, note] of [
        ['operator-2', 'Solicitou análise do treinamento concluído antes da transferência para Manaus.'],
        ['operator-3', 'Pediu aproveitamento de um curso anterior, sem comprovação da prática supervisionada.'],
      ] as const) {
        const row = await recognise(as, { relationshipId: story.relationship(`relationship:${key}`).id,
          certificationCode: 'plant_forklift', completedOn: story.date({ days: -35 }), minutes: 120, note });
        if (key === 'operator-3') await decideRecognition(as, { id: row.id, decision: 'rejected', effectiveOn: story.anchor,
          reason: 'O registro não comprova a prática acompanhada exigida nesta função.' }, { expectedVersion: row.version });
      }
    });
  },
};
