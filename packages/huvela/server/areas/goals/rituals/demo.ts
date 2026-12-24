/**
 * Operation group `rituals`'s part of the `goals` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import type { DemoSeed } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { demoCycleId } from '../cycles/demo';
import { writeActivation, writeDraft } from '../plans/goals';
import { writeRitual } from './meetings';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const cycleId = demoCycleId(story, 'year');
    const facilitator = story.persona('manager');
    const participants = [story.relationship('relationship:operator').id, story.persona('administrator').relationshipId];
    const year = LocalDate.parts(story.anchor).year;
    const first = LocalDate.max(LocalDate.of(year, 1, 1), story.date({ days: -14 }));
    for (const [index, kind] of (['review', 'follow_up'] as const).entries()) {
      await writeRitual(ctx, {
        cycleId, kind, heldOn: index === 0 ? first : story.anchor, scope: { kind: 'cycle' },
        facilitatorRelationshipId: facilitator.relationshipId, participants,
        notes: 'A equipe revisou os obstáculos do trabalho e combinou os próximos passos.',
        decisions: index === 0 ? [{ goalId: story.id('goals:goal:fabrica-refugo'), text: 'Revisar o roteiro de inspeção.', initiative: { title: 'Conferir o roteiro com a produção' } }] : [],
      }, { id: story.id(`goals:ritual:${kind}`) });
    }
    const accountable = story.persona('administrator');
    const row = await writeDraft(ctx, {
      newId: story.id('goals:goal:revisao-interna'), cycleId, owner: { kind: 'organization' },
      accountableRelationshipId: accountable.relationshipId, visibility: 'confidential', definition: { title: 'Revisão interna' },
    }, { as: 'accountable', asRelationshipId: accountable.relationshipId });
    await writeActivation(ctx, { goalId: row.id }, { as: 'accountable' });
  },
};
