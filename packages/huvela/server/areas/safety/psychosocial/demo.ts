/**
 * Operation group `psychosocial`'s part of the `safety` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { asPersona, type DemoSeed } from '../../../demo';
import { grantAccess, linkedUsersOf, listProfiles, PERSONA_USER_PREFIX } from '../../../kernel/access';
import { storeDocument } from '../../../kernel/documents';
import { withActor } from '../../../kernel/http';
import { myAdmissions, submitAnswers } from '../../../kernel/questionnaire';
import { LocalDate } from '../../../kernel/time';
import { saveProfessional } from '../programmes';
import { collectionOpening } from './assessment';
import { psychosocial } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const plant = story.establishment('establishment:manaus');
    const office = story.establishments.find(site => site.key === 'establishment:lisboa');
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: ['huvela.safety.psychosocial_manage', 'huvela.safety.documents_manage', 'huvela.documents.manage', 'huvela.documents.view'] }, async as => as);
    if (!ctx) return;
    const professional = await saveProfessional(ctx, { name: 'Lívia do Prado (Demonstração)', council: 'DEMO', jurisdiction: 'AM', number: 'DEMO-0002', from: LocalDate.addMonths(story.anchor, -12) });
    const title = 'Amostra fictícia — instrumento não validado';
    const bands = ['unfavourable', 'neutral', 'favourable'];
    const plan = await psychosocial.planAssessment(ctx, {
      title: 'Avaliação psicossocial da fábrica de Manaus', scope: { kind: 'establishment', id: plant.id }, professionalId: professional.id, method: 'survey',
      template: { title, items: [
        { id: 'pace', text: 'O ritmo de trabalho permite pausas adequadas.', factor: 'workload', direction: 'ascending', bands },
        { id: 'support', text: 'A equipe recebe apoio quando o trabalho acumula.', factor: 'support', direction: 'ascending', bands },
      ] },
    });
    const respondents = new Set<string>();
    const open = collectionOpening(async (actor, people) => {
      const linked = await linkedUsersOf(actor, people);
      return new Map(people.map((id) => {
        const user = linked.get(id) ?? `demo-respondent:psychosocial:${id}`;
        respondents.add(user);
        return [id, user];
      }));
    });
    await open(ctx, { assessmentId: plan.id });
    for (const [index, userId] of [...respondents].entries()) {
      const actor = withActor(ctx, { kind: 'user', userId, name: 'Participante da demonstração' }, ['huvela.self.use']);
      const admission = (await myAdmissions(actor, {})).find(item => item.title['pt-br'] === title);
      if (admission) await submitAnswers(actor, { admissionId: admission.id, answers: { pace: index % 3 + 1, support: (index + 1) % 3 + 1 } });
    }
    const document = await storeDocument(ctx, {
      legalEntityId: plant.legalEntityId, type: 'other', dataClass: 'employment', title: 'Observações do trabalho — demonstração',
      file: { name: 'observacoes-demo.html', bytes: new TextEncoder().encode('<p>Observações fictícias sobre pausas e passagem de turno.</p>'), generated: 'text/html' },
    });
    const ref = await psychosocial.attachEvidence(ctx, { assessmentId: plan.id, kind: 'document', referenceId: document.id });
    await psychosocial.closeCollection(ctx, { assessmentId: plan.id });
    await psychosocial.recordConclusion(ctx, { assessmentId: plan.id, conclusions: [
      { factor: 'workload', level: 'Moderado', basis: 'Rever a cobertura de pausas nos picos de produção.', evidenceIds: [ref.id] },
      { factor: 'support', level: 'Baixo', basis: 'Manter a passagem de turno estruturada.', evidenceIds: [ref.id] },
    ] });
    await psychosocial.releaseSummary(ctx, { assessmentId: plan.id, text: 'Rever a cobertura de pausas e manter a passagem de turno estruturada. Amostra fictícia, não validada.' });
    const profiles = await listProfiles(loader, {});
    const reader = profiles.find(profile => profile.key === 'safety.psychosocial_reader');
    if (reader) await grantAccess(loader, { userId: `${PERSONA_USER_PREFIX}manager`, profileId: reader.id, legalEntityIds: [plant.legalEntityId], reason: 'Consulta do resumo fictício da fábrica.' });
    if (office) {
      const specialist = profiles.find(profile => profile.key === 'safety.professional');
      if (!specialist) return;
      await grantAccess(loader, { userId: `${PERSONA_USER_PREFIX}administrator`, profileId: specialist.id, legalEntityIds: [office.legalEntityId], reason: 'Plano de avaliação fictício em Lisboa.' });
      await psychosocial.planAssessment(ctx, { title: 'Avaliação qualitativa de Lisboa', scope: { kind: 'establishment', id: office.id }, professionalId: professional.id, method: 'qualitative' });
    }
  },
};
