/**
 * Operation group `conversations`'s part of the `career` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { myCareer } from '../profile';
import { acknowledgeSummary, planConversation, recordConversation } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const held = await asPersona(ctx, { story, persona: 'employee', permissions: ['huvela.career.self'] }, async (actor) => {
      const [relationship] = (await myCareer(actor, {})).relationships;
      if (relationship?.managerPersonId !== story.persona('manager').personId) return null;
      const planned = await planConversation(actor, { relationshipId: relationship.relationshipId, counterpartId: relationship.managerPersonId,
        role: 'manager', date: story.date({ days: -7 }), topics: ['aspirations', 'possibilities'] });
      return recordConversation(actor, { conversationId: planned.id, summary: 'Conversamos sobre acompanhar a passagem de turno e apoiar a integração de novos colegas.' });
    });
    if (held) {
      await asPersona(ctx, { story, persona: 'manager', permissions: ['huvela.career.self'] }, actor => acknowledgeSummary(actor, { conversationId: held.id }));
      await asPersona(ctx, { story, persona: 'employee', permissions: ['huvela.career.self'] }, actor => planConversation(actor, {
        relationshipId: story.persona('employee').relationshipId, counterpartId: story.persona('manager').personId,
        role: 'manager', date: story.date({ days: 12 }), topics: ['strengths', 'interests'],
      }));
    }
  },
};
