/**
 * Operation group `mentoring`'s part of the `learning` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { acceptPair, mentoring, proposePair, saveProgramme, signUp } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const mentor = story.persona('administrator');
    const mentee = story.persona('employee');
    const permissions = ['huvela.learning.request', 'huvela.learning.manage'] as const;
    const name = 'Mentoria de melhoria contínua';
    await asPersona(ctx, { story, persona: mentor.key, permissions }, async (as) => {
      if ((await mentoring(as, {})).programmes.some(row => row.name === name)) return;
      const programme = await saveProgramme(as, { ownerRelationshipId: mentor.relationshipId, name, purpose: 'Acompanhar a prática de melhoria no trabalho.',
        startsOn: story.anchor, endsOn: LocalDate.addDays(story.anchor, 90) });
      await signUp(as, { programmeId: programme.id, relationshipId: mentor.relationshipId, role: 'mentor' });
      const signup = await asPersona(ctx, { story, persona: mentee.key, permissions: ['huvela.learning.request'] }, member =>
        signUp(member, { programmeId: programme.id, relationshipId: mentee.relationshipId, role: 'mentee' }));
      if (!signup) return;
      const pair = await proposePair(as, { programmeId: programme.id, mentorRelationshipId: mentor.relationshipId, menteeRelationshipId: mentee.relationshipId,
        goals: ['Preparar uma pequena experiência de melhoria.'] });
      const accepted = await acceptPair(as, { pairId: pair.id, relationshipId: mentor.relationshipId }, { expectedVersion: pair.version });
      await asPersona(ctx, { story, persona: mentee.key, permissions: ['huvela.learning.request'] }, member =>
        acceptPair(member, { pairId: pair.id, relationshipId: mentee.relationshipId }, { expectedVersion: accepted.version }));
    });
  },
};
