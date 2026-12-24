/**
 * Operation group `adaptation`'s part of the `occupational-health` area's demo: `null`, or `{
 * seed(ctx, story) }` adding this group's facts through entry points, with ids derived from story
 * keys. The area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, createProfile, grantAccess } from '../../../kernel/access';
import { LocalDate } from '../../../kernel/time';
import { DETERMINE } from '../exams/store';
import { MANAGE_ADAPTATION, advancePlan, openPlan, saveAccommodation, saveRestriction } from './operations';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    const worker = site && story.relationships.find(row => row.establishmentId === site.id && !row.draft && !row.end && row.start < story.anchor);
    if (!site || !worker) return;
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: [DETERMINE, MANAGE_ADAPTATION, 'huvela.health_occupational.read'] }, async as => as);
    if (!ctx) return;
    // The exams seed grants plan management. Add only the nonclinical class needed for the restriction.
    const profile = await createProfile(loader, { name: 'Restrições funcionais de demonstração', capabilities: [DETERMINE], dataClasses: ['health_occupational'] });
    await grantAccess(loader, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [site.legalEntityId],
      reason: 'Registro da restrição funcional fictícia da fábrica de Manaus',
    });
    const from = story.anchor;
    const followUpOn = LocalDate.addDays(from, 7);
    const { id } = await saveRestriction(ctx, { relationshipId: worker.id, from, until: LocalDate.addDays(from, 60), reviewOn: followUpOn, type: 'lifting_limit', value: '10' });
    const plan = await openPlan(ctx, { relationshipId: worker.id, from, origin: 'return', followUpOn, restrictionIds: [id] });
    await saveAccommodation(ctx, { planId: plan.id, type: 'task', ownerPersonId: worker.personId, dueOn: from, state: 'in_place', checkOn: followUpOn });
    await advancePlan(ctx, { planId: plan.id, state: 'agreed', compatibleWork: true });
    await advancePlan(ctx, { planId: plan.id, state: 'monitoring' });
    const analyst = story.relationships.find(row => row.id !== worker.id && row.establishmentId === site.id && !row.draft && !row.end && row.start < from);
    if (analyst) {
      const workplace = await openPlan(ctx, { relationshipId: analyst.id, from, origin: 'worker_request', followUpOn: LocalDate.addDays(from, 10) });
      await saveAccommodation(ctx, { planId: workplace.id, type: 'place', ownerPersonId: worker.personId, dueOn: LocalDate.addDays(from, 3), state: 'agreed' });
      await advancePlan(ctx, { planId: workplace.id, state: 'agreed', compatibleWork: true });
    }
  },
};
