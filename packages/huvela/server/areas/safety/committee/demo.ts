/**
 * Operation group `committee`'s part of the `safety` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { asPersona, type DemoSeed } from '../../../demo';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../../kernel/access';
import { storeDocument } from '../../../kernel/documents';
import { LocalDate } from '../../../kernel/time';
import { openElection, openTerm, recordResult, registerCandidacy, saveMeeting } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const plant = story.establishments.find(row => row.key === 'establishment:manaus');
    if (!plant) return;
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: ['huvela.safety.committee_manage', 'huvela.safety.committee_view', 'huvela.documents.manage', 'huvela.documents.view'] }, async actor => actor);
    if (!ctx) return;
    const profile = (await listProfiles(loader, {})).find(row => row.key === 'safety.administrator');
    if (!profile) throw new Error('The Committee demo requires the Safety Administrator reference profile');
    await grantAccess(loader, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [plant.legalEntityId],
      reason: 'Administração da comissão de segurança da fábrica de Manaus',
    });
    const from = LocalDate.addMonths(story.anchor, -3);
    const term = await openTerm(ctx, { establishmentId: plant.id, from, until: LocalDate.addDays(LocalDate.addYears(from, 1), -1), headcount: 25, riskGrade: 3 });
    const document = (title: string) => storeDocument(ctx, { legalEntityId: plant.legalEntityId, type: 'other', dataClass: 'employment', title,
      file: { name: 'comissao-demo.html', bytes: new TextEncoder().encode('<p>Registro fictício para demonstração.</p>'), generated: 'text/html' },
    });
    const notice = await document('Edital da eleição da comissão — demonstração');
    const election = await openElection(ctx, { termId: term.id, noticeId: notice.id });
    const candidate = election.voterRoll.find(id => story.relationships.some(row => row.id === id && row.start <= election.calendar.nominationsOpen));
    if (candidate) {
      await registerCandidacy(ctx, { electionId: election.id, relationshipId: candidate, declaredOn: election.calendar.nominationsOpen });
      const minutes = await document('Ata da eleição da comissão — demonstração');
      const turnout = Math.ceil(election.voterRoll.length * 0.7);
      await recordResult(ctx, { electionId: election.id, on: election.calendar.vote, turnout: [turnout], votes: [{ relationshipId: candidate, count: turnout }], minutesId: minutes.id });
    }
    const topics = ['prevention', 'harassment_prevention', 'emergency_drill'];
    for (const [index, topic] of topics.entries()) {
      const minutes = await document(`Ata da reunião ${index + 1} — demonstração`);
      await saveMeeting(ctx, { termId: term.id, on: LocalDate.addMonths(from, index), topics: [topic], attendance: [], minutesId: minutes.id });
    }
  },
};
