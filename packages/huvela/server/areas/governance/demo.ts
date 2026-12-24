/**
 * The `governance` area's facts in the shared demo story, added through the area's own audited
 * paths: Grupo Taruvel's privacy officer has
 *
 * - an access request from the terminated sales representative, received three weeks ago and past
 *   its deadline (the privacy demo already holds their records for a labour claim);
 * - a confirmation request from the accountant who moved between the two Brazilian companies,
 *   spanning both, inside its deadline;
 * - an access request from the marketing analyst about their dependants' data, two days from its
 *   deadline (the countdowns show one near, one past and one inside its deadline);
 * - an erasure request from the plant operator, closed in part, the answer explaining what the law
 *   keeps;
 * - an access request answered six years ago whose purpose has ended: the disposal sweep proposes
 *   it in a batch that waits for approval;
 * - an incident (payslips e-mailed to the wrong address) assessed as a relevant risk, communicated
 *   to the authority and not yet to the people affected;
 * - an older incident (a notebook with admission forms stolen from a company car) still waiting for
 *   its assessment, both communication deadlines past;
 * - the production coordinator's consent to the use of their image in internal communication,
 *   proved by the Acceptance they gave of the code of conduct, for eleven months (its expiry is
 *   due work, so the owning area hears of it);
 * - the Ethics channel, receiving at a fictional address, with three Ethics Referrals: a comment
 *   forwarded from an anonymous survey (text only, no Round), a report the HR desk passed on with
 *   the plant operator's consent to share their identity, and an older one from the intranet's
 *   moderation that a handler already took up;
 * - the HR generalist's own reads of their occupational health certificate, made as the persona
 *   through the documents entry points, so the access log holds entries of the load itself.
 *
 * The audit trail and the access log the viewers show come from every module's seed. Read by
 * `server/demo/seeds.ts`; never in the production bundle.
 */
import { type DemoSeed, asPersona, at } from '../../demo';
import { acceptancesGivenBy, myDocuments, readLink } from '../../kernel/documents';
import { endPurpose } from '../../kernel/privacy';
import { Instant, LocalDate } from '../../kernel/time';
import { defaults } from './defaults';
import { insertConsent } from './consents';
import { saveChannel } from './ethics/channel';
import { insertReferral, takeUp } from './ethics/referrals';
import { assess, insertIncident, noteCommunication } from './incidents';
import { insertRequest } from './requests';
import { REQUESTS_ACTIVITY, registryHolds } from './shared';

export const demo: DemoSeed = {
  dependsOn: ['structure', 'documents', 'privacy'],
  async seed(ctx, story) {
    const days = (offset: number) => LocalDate.addDays(story.anchor, offset);

    const terminated = story.relationship(story.cases.terminated);
    await insertRequest(ctx, {
      personId: terminated.personId,
      legalEntityId: terminated.legalEntityId,
      right: 'access',
      channel: 'email',
      receivedOn: days(-21),
      details: 'Pede cópia de todos os dados pessoais tratados durante o contrato, incluindo registros de ponto e avaliações.',
    });

    const [before, after] = story.cases.groupTransfer.map(key => story.relationship(key));
    await insertRequest(ctx, {
      personId: after!.personId,
      legalEntityId: after!.legalEntityId,
      otherLegalEntityIds: before!.legalEntityId === after!.legalEntityId ? [] : [before!.legalEntityId],
      right: 'confirmation',
      channel: 'app',
      receivedOn: days(-3),
      details: 'Quer saber se a empresa anterior do grupo ainda trata seus dados depois da transferência.',
    });

    const analyst = story.relationship(story.cases.parentWithDependants);
    await insertRequest(ctx, {
      personId: analyst.personId,
      legalEntityId: analyst.legalEntityId,
      right: 'access',
      channel: 'email',
      receivedOn: days(-13),
      details: 'Pede cópia dos dados dos dependentes cadastrados para conferir antes da declaração do imposto de renda.',
    });

    const employee = story.persona('employee');
    const operator = story.relationship(employee.relationshipKey);
    await insertRequest(ctx, {
      personId: operator.personId,
      legalEntityId: operator.legalEntityId,
      right: 'erasure',
      channel: 'in_person',
      receivedOn: days(-40),
      details: 'Pediu a eliminação das fotos do crachá antigo e do cadastro no clube de benefícios.',
    }, {
      closed: {
        outcome: 'partially_fulfilled',
        answer: 'Eliminamos a foto do crachá antigo e o cadastro no clube de benefícios. Os registros do contrato de trabalho, de ponto e de recolhimentos são mantidos pelo prazo legal de guarda e foram explicados no atendimento.',
      },
    });

    const [rehiredFirst] = story.cases.rehire.map(key => story.relationship(key));
    const old = await insertRequest(ctx, {
      personId: rehiredFirst!.personId,
      legalEntityId: rehiredFirst!.legalEntityId,
      right: 'access',
      channel: 'letter',
      receivedOn: LocalDate.addYears(days(-30), -6),
      details: 'Pediu cópia dos dados do primeiro contrato.',
    }, { closed: { outcome: 'fulfilled', answer: 'Cópia entregue em mãos, com protocolo assinado.' } });
    if (registryHolds(REQUESTS_ACTIVITY)) {
      await endPurpose(ctx, { activity: REQUESTS_ACTIVITY, legalEntityId: old.legalEntityId, personId: old.personId, anchor: LocalDate.addYears(story.anchor, -6) });
    }

    const plant = story.legalEntities[0]!;
    const incident = await insertIncident(ctx, {
      legalEntityIds: [plant.id],
      title: 'Holerites enviados por e-mail ao destinatário errado',
      description: 'Um lote de holerites de outubro foi enviado a um endereço externo por erro de digitação na lista de distribuição. O destinatário confirmou a exclusão.',
      detectedAt: Instant.parse(`${days(-2)}T14:30:00-03:00`),
      awareOn: days(-2),
      dataClasses: ['payroll_financial', 'directory'],
      subjectsAffected: 18,
    });
    await assess(ctx, {
      id: incident.id,
      relevantRisk: true,
      assessment: 'Dados financeiros de 18 pessoas expostos a terceiro: risco relevante. Lista de distribuição corrigida e envio por e-mail suspenso.',
    });
    await noteCommunication(ctx, { id: incident.id, to: 'authority', on: days(-1) });

    const logistics = story.legalEntities[1]!;
    await insertIncident(ctx, {
      legalEntityIds: [logistics.id],
      title: 'Notebook com fichas de admissão furtado de veículo da empresa',
      description: 'O notebook de uma analista de RH foi furtado de um carro da frota. Continha fichas de admissão digitalizadas de sete pessoas contratadas no mês. O disco não era criptografado; boletim de ocorrência registrado.',
      detectedAt: Instant.parse(`${days(-8)}T09:15:00-03:00`),
      awareOn: days(-8),
      dataClasses: ['personal_identity', 'directory'],
      subjectsAffected: 7,
    });

    for (const item of defaults.items) await item.insert(ctx);
    const manager = story.persona('manager');
    const coordinator = story.relationship(manager.relationshipKey);
    const [proof] = await acceptancesGivenBy(ctx, { personId: manager.personId });
    if (proof) {
      await insertConsent(ctx, { personId: manager.personId, legalEntityId: coordinator.legalEntityId, purpose: 'internal_communication_image', acceptanceId: proof.id, expiresOn: days(335) });
    }

    await at(ctx, days(-30), past => saveChannel(past, { address: 'https://canal-etico.taruvel.example.test · 0800 000 0000', receiving: true }));
    const moderated = await at(ctx, days(-20), past => insertReferral(past, {
      source: { area: 'intranet' },
      text: 'Publicação no mural com piadas sobre a religião de um colega da logística, sinalizada por três pessoas como assédio. A moderação retirou o conteúdo e encaminhou ao canal sem identificar quem sinalizou.',
      shareReporter: false,
    }));
    await at(ctx, days(-18), past => takeUp(past, moderated.referralId));
    await at(ctx, days(-6), past => insertReferral(past, {
      source: { area: 'climate' },
      text: 'Comentário de pesquisa anônima: "Meu líder grita com a equipe e ameaça quem pede para sair no horário."',
      shareReporter: false,
    }));
    await at(ctx, days(-2), past => insertReferral(past, {
      source: { area: 'services' },
      text: 'Relatou no atendimento que recebe mensagens de cunho sexual de um colega fora do horário de trabalho e pediu que o caso fosse levado ao canal de denúncias.',
      shareReporter: true,
      reporterPersonId: employee.personId,
    }));

    // The HR generalist opens "My documents" and downloads their occupational health certificate,
    // through the entry points a signed-in user calls: reads of a sensitive class, which the access
    // log viewer then shows under their name. Their Host Role (editor) carries the class Permission
    // every reader of the class needs. The `access` seed, which links the persona, is listed before
    // every area; a load without it (a test that seeds a few modules) reads nothing.
    await asPersona(ctx, { story, persona: 'hr_generalist', permissions: ['huvela.self.use', 'huvela.health_occupational.read'] }, async (as) => {
      const { documents } = await myDocuments(as, {});
      const certificate = documents.find(item => item.dataClass === 'health_occupational' && item.current !== null);
      if (certificate?.current) await readLink(as, { versionId: certificate.current.id });
    });
  },
};
