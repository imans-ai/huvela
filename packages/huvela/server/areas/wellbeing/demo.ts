import { type DemoSeed, asPersona } from '../../demo';
import { storeDocument } from '../../kernel/documents';
import { createExternalParty } from '../people';
import { enrol, openInterestCount, programmeKind, saveProgramme, saveProviderReport } from './index';
import { MANAGE, REPORTS } from './model';

export const demo: DemoSeed = {
  dependsOn: ['people', 'org', 'access', 'audience', 'documents'],
  async seed(ctx, story) {
    const provider = await createExternalParty(ctx, {
      id: story.id('wellbeing:assistance'), type: 'organization', name: 'Apoio Cedro Azul', country: 'BR', roles: ['assistance_provider'],
    });
    const base = { providerId: provider.id, audience: { groups: [[]] }, startsOn: story.date({ days: -45 }), endsOn: story.date({ days: 90 }) };
    const running = await saveProgramme(ctx, { ...base, title: 'Grupo de corrida do Taruvel', description: 'Encontro aos sábados, com percurso para iniciantes.', category: 'physical_activity', kind: 'enrolment', capacity: 12 });
    await asPersona(ctx, { story, persona: 'employee', permissions: ['huvela.wellbeing.view'] }, worker => enrol(worker, { programmeId: running.id }));
    await saveProgramme(ctx, { ...base, title: 'Conversa sobre finanças', description: 'Planejamento do orçamento e reserva para imprevistos.', category: 'financial_education', kind: 'information' });
    const assistance = await saveProgramme(ctx, { ...base, title: 'Canal de apoio confidencial', description: 'Procure diretamente a equipe do Apoio Cedro Azul.', category: 'mental_health_support', kind: 'confidential_service', link: 'https://apoio-cedro-azul.example/' });
    const campaign = await saveProgramme(ctx, { ...base, title: 'Campanha de vacinação', description: 'Consulta anônima para planejar a próxima campanha.', category: 'vaccination', kind: 'information' });
    await openInterestCount(ctx, { programmeId: campaign.id });
    await asPersona(ctx, { story, persona: 'administrator', permissions: [MANAGE, REPORTS, 'huvela.documents.manage', 'huvela.documents.view'] }, async (as) => {
      const source = await storeDocument(as, {
        type: 'other', legalEntityId: story.legalEntity('legal-entity:taruvel-industria').id, dataClass: 'employment',
        subject: { kind: programmeKind, id: assistance.id },
        file: { name: 'provider-report.html', generated: 'text/html', bytes: new TextEncoder().encode('<p>DEMO — Menos de cinco participantes no trimestre.</p>') },
      });
      await saveProviderReport(as, { programmeId: assistance.id, year: 2026, quarter: 3, figures: { participants: 3 }, sourceDocumentId: source.id });
    });
  },
};
