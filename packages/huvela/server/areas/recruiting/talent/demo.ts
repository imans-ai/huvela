import { asPersona, at, type DemoStory } from '../../../demo';
import { PERSONA_USER_PREFIX, createProfile, grantAccess } from '../../../kernel/access';
import { storeDocument } from '../../../kernel/documents';
import type { CommandContext } from '../../../kernel/http';
import { createPersonFromSource } from '../../people';
import { CANDIDATE_SOURCE } from '../candidacies/kinds';
import { RECRUITING_MANAGE } from '../configuration/kinds';
import { TALENT_SEARCH } from './kinds';
import { inviteToPool, recordPoolConsent, withdrawFromPool } from './pool';
import { writeProfile } from './profile';
import { addProspect, recordProspectNotice, suppressContact } from './prospects';

const file = (name: string, body: string) => ({ name, bytes: new TextEncoder().encode(`<p>${body}</p>`), generated: 'text/html' as const });

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const legalEntityId = story.id('legal-entity:taruvel-industria');
    const administrator = { story, persona: 'administrator' as const, permissions: [RECRUITING_MANAGE, 'huvela.access.manage', 'huvela.documents.view', 'huvela.documents.manage'] as const };
    await asPersona(ctx, administrator, async (admin) => {
      const profile = await createProfile(admin, { name: 'Banco de talentos da indústria', capabilities: [TALENT_SEARCH, 'huvela.documents.view', 'huvela.documents.manage'], dataClasses: ['directory', 'personal_identity', 'recruitment'] });
      await grantAccess(ctx, { userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [legalEntityId], reason: 'Registra avisos e consentimentos do banco de talentos.' });
      const policy = await storeDocument(admin, {
        type: 'policy', legalEntityId, dataClass: 'directory', title: 'Aviso e termo do banco de talentos',
        file: file('termo.html', 'O banco de talentos é opcional. Você pode retirar seu consentimento a qualquer momento.'),
      });
      const textVersionId = policy.current!.id;
      await addProspect(admin, { legalEntityId, name: 'Lídia Guedes Pires', email: 'lidia.guedes@talentos.example', origin: 'referred' });
      await at(admin, story.date({ days: -31 }), past => addProspect(past, { legalEntityId, name: 'Paulo Matias Alves', email: 'paulo.matias@talentos.example', origin: 'sourced' }));
      const examples = [
        { key: 'nara', name: 'Nara Luz Fontes', headline: 'Controle de qualidade em linhas de envase', days: 10 },
        { key: 'adilson', name: 'Adilson Vale Martins', headline: 'Manutenção de equipamentos industriais', days: 180 },
        { key: 'katia', name: 'Kátia Luz Pimenta', headline: 'Operação de empilhadeira e expedição', days: 240 },
      ];
      for (const item of examples) {
        const email = `${item.key}@talentos.example`;
        const made = await createPersonFromSource(admin, {
          source: CANDIDATE_SOURCE, identity: { legalName: item.name }, contact: { personal_email: { personalEmail: email } },
          legalEntityId, id: story.id(`recruiting:pool-person-${item.key}`),
        });
        const personId = made.person.id;
        await writeProfile(admin, { personId, headline: item.headline }, { expectVersion: false });
        const prospect = await addProspect(admin, { legalEntityId, name: item.name, email, origin: 'referred' });
        await recordProspectNotice(admin, { id: prospect.id, documentId: policy.id, versionId: textVersionId });
        const invitation = await inviteToPool(admin, { personId, legalEntityId, prospectId: prospect.id });
        const evidence = await storeDocument(admin, { type: 'other', personId, legalEntityId, dataClass: 'personal_identity', file: file('resposta.html', 'Aceito participar do banco de talentos.') });
        const membership = await recordPoolConsent(admin, { id: invitation.id, textDocumentId: policy.id, textVersionId, evidenceDocumentId: evidence.id, expiresOn: story.date({ days: item.days }) });
        if (item.key === 'katia') {
          await withdrawFromPool(admin, { id: membership.id, reason: 'A candidata pediu para não receber novos contatos.' });
          await suppressContact(admin, { legalEntityId, email, reason: 'objection' });
        }
      }
    });
  },
};
