import { type DemoSeed, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, createProfile, grantAccess, listProfiles } from '../../../kernel/access';
import { storeDocument } from '../../../kernel/documents';
import { LocalDate } from '../../../kernel/time';
import { saveProfessional, saveTechnicalDocument } from '../programmes';
import { confirmAssignment, publishGroupRevision } from './assignments';
import { DOCUMENTS, type Hazard, MANAGE } from './model';
import type { SocialSecurityConclusion } from './ports';
import { saveEnvironment, saveGroupVersion, saveMappingRule, saveSafetyProfile } from './register';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    if (!site) return;
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: [DOCUMENTS, MANAGE, 'huvela.documents.view', 'huvela.documents.manage'] }, async as => as);
    if (!ctx) return;
    const profile = (await listProfiles(loader, {})).find(row => row.key === 'safety.professional');
    if (!profile) throw new Error('The Safety demo requires the Safety Professional reference profile');
    await grantAccess(loader, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [site.legalEntityId],
      reason: 'Registro das exposições ocupacionais da fábrica de Manaus',
    });
    const documentReader = await createProfile(loader, {
      name: 'Leitura do inventário ocupacional', capabilities: ['huvela.documents.view'], dataClasses: ['employment'],
    });
    await grantAccess(loader, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: documentReader.id, legalEntityIds: [site.legalEntityId],
      reason: 'Consulta ao inventário para o registro técnico da fábrica',
    });
    const from = LocalDate.parse(`${story.anchor.slice(0, 7)}-01`);
    const professional = await saveProfessional(ctx, { name: 'Helena do Vale (Demonstração)', council: 'DEMO', jurisdiction: 'AM', number: 'DEMO-0001', from });
    const document = await storeDocument(ctx, {
      legalEntityId: site.legalEntityId, type: 'other', dataClass: 'employment', title: 'Inventário fictício — demonstração',
      file: { name: 'inventario-demo.html', bytes: new TextEncoder().encode('<p>Demonstração: inventário fictício, sem validade técnica.</p>'), generated: 'text/html' },
    });
    if (!document.current) throw new Error('Demo inventory has no issued version');
    const source = await saveTechnicalDocument(ctx, { type: 'risk_inventory', legalEntityId: site.legalEntityId, establishmentIds: [site.id], professionalId: professional.id, documentId: document.id, documentVersionId: document.current.id, issuedOn: from, effectiveFrom: from, signatureForm: 'demo', audience: 'staff' });
    await saveSafetyProfile(ctx, { establishmentId: site.id, from });
    const report = await saveTechnicalDocument(ctx, { type: 'social_security_exposure_report', legalEntityId: site.legalEntityId, establishmentIds: [site.id], professionalId: professional.id, documentId: document.id, documentVersionId: document.current.id, issuedOn: from, effectiveFrom: from, signatureForm: 'demo', audience: 'staff' });
    const records: { code: string; name: string; activities: string; hazards: Hazard[]; unit?: string; socialSecurity?: SocialSecurityConclusion }[] = [
      { code: 'production', name: 'Produção', activities: 'Operação das linhas de produção', hazards: [{ category: 'physical', code: '02.01.001', tableVersion: 'demo', evaluation: 'quantitative', intensity: '88', unit: 'dB(A)', technique: 'Dosimetria fictícia — demonstração' }, { category: 'ergonomic', code: 'repetitive_work' }], unit: 'unit:production', socialSecurity: { years: 25, agentCodes: ['02.01.001'] } },
      { code: 'maintenance', name: 'Manutenção', activities: 'Inspeção e manutenção das máquinas', hazards: [{ category: 'physical', code: '02.01.001' }, { category: 'accident', code: 'electricity' }], unit: 'unit:maintenance' },
      { code: 'handling', name: 'Movimentação de materiais', activities: 'Movimentação em área sinalizada', hazards: [{ category: 'accident', code: 'vehicle_traffic' }] },
      { code: 'quality', name: 'Laboratório de qualidade', activities: 'Análise de amostras no laboratório', hazards: [{ category: 'chemical', code: 'lab_solvents' }], unit: 'unit:quality' },
      { code: 'office', name: 'Administração da fábrica', activities: 'Atividades administrativas', hazards: [{ category: null, code: '09.01.001' }], unit: 'unit:manaus-plant', socialSecurity: { years: null, agentCodes: ['09.01.001'] } },
    ];
    for (const record of records) {
      const environment = await saveEnvironment(ctx, { establishmentId: site.id, name: record.name, description: record.activities, from });
      const saved = await saveGroupVersion(ctx, { ...record, establishmentId: site.id, environmentIds: [environment.id], technicalDocumentId: record.socialSecurity ? report.id : source.id });
      await publishGroupRevision(ctx, { ...saved, date: from });
      const unit = story.units.find(row => row.key === record.unit);
      if (!unit) continue;
      await saveMappingRule(ctx, { groupId: saved.groupId, criteria: { unitId: unit.id } });
      for (const worker of story.relationships.filter(row => row.establishmentId === site.id && row.unitId === unit.id && !row.draft && row.start <= from && (!row.end || row.end >= from))) {
        await confirmAssignment(ctx, { relationshipId: worker.id, groupId: saved.groupId, date: from });
      }
    }
  },
};
