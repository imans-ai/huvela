/**
 * Operation group `compliance`'s part of the `learning` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { certifications, raiseRetraining } from '../certifications';
import { saveRequirement } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const date = story.date({ days: -1 });
    if (!(await certifications(ctx, { date })).some(row => row.code === 'plant_forklift')) return;
    await saveRequirement(ctx, { code: 'plant_operator_training', certificationCode: 'plant_forklift', effectiveFrom: date, due: { kind: 'by_date', date },
      applicability: [{ kind: 'legal_entity', values: [story.legalEntity('legal-entity:taruvel-industria').id] }], exemptible: true,
    });
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.learning.manage'] }, as => raiseRetraining(as, { certificationCode: 'plant_forklift', scope: { kind: 'relationship', id: story.relationship('relationship:operator-3').id },
      reason: 'procedure_change', sourceRef: 'demo:forklift-procedure-change', from: date, due: date,
    }));
  },
};
