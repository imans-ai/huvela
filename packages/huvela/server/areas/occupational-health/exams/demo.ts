/**
 * Operation group `exams`'s part of the `occupational-health` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../../kernel/access';
import { Instant, LocalDate } from '../../../kernel/time';
import { createExternalParty } from '../../people';
import { issueReferral, openExam, recordAppointment, recordPerformed } from './commands';
import { MANAGE } from './store';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    if (!site) return;
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: [MANAGE, 'huvela.safety.view', 'huvela.people.manage', 'huvela.health_occupational.read'] }, async as => as);
    if (!ctx) return;
    const profile = (await listProfiles(loader, {})).find(row => row.key === 'safety.administrator');
    if (!profile) throw new Error('The Exams demo requires the Safety Administrator reference profile');
    await grantAccess(loader, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [site.legalEntityId],
      reason: 'Agendamento dos exames ocupacionais da fábrica de Manaus',
    });
    const workers = story.relationships.filter(row => row.establishmentId === site.id && !row.draft && !row.end && row.start < story.anchor).slice(0, 6);
    const clinic = await createExternalParty(loader, { type: 'organization', name: 'Clínica Ipê do Norte (demonstração)', country: 'BR', roles: ['occupational_clinic'] });
    for (const [index, worker] of workers.entries()) {
      const dueOn = LocalDate.addDays(story.anchor, index < 3 ? -(index + 1) * 10 : (index - 2) * 5);
      const row = await openExam(ctx, { relationshipId: worker.id, dueOn, purpose: 'periodic', anchor: 'opening' });
      if (index === 0 || index === 3) {
        const person = story.persons.find(item => item.id === worker.personId);
        const name = person && (person.socialName ?? person.civilName);
        if (name) await issueReferral(ctx, { examId: row.id, clinicId: clinic.id, workerName: `${name.given} ${name.family}` });
      }
      if (index === 3) await recordAppointment(ctx, { examId: row.id, at: Instant.parse(`${dueOn}T13:00:00Z`), place: 'Ambulatório da fábrica (demonstração)' });
      if (index === 4) await recordPerformed(ctx, { examId: row.id, performedOn: LocalDate.addDays(story.anchor, -1), procedures: [] });
      if (index === 5) await recordAppointment(ctx, { examId: row.id, at: Instant.parse(`${LocalDate.addDays(story.anchor, -1)}T13:00:00Z`), place: 'Ambulatório da fábrica (demonstração)', state: 'no_show' });
    }
  },
};
