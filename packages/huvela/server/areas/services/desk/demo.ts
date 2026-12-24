/**
 * Operation group `desk`'s part of the `services` area's demo: the Reply Templates of the HR and
 * Payroll Desks, in Brazilian Portuguese with one English edition, written as the Desks' own texts.
 * The Desks themselves, the routing rules and the assignments are the `requests` part's, which runs
 * first. Text a person would type is in Brazilian Portuguese.
 */
import type { DemoStory } from '../../../demo';
import { type CommandContext, withActor } from '../../../kernel/http';
import { people } from '../../../kernel/people-port';
import { SERVICES_FOR_ME, servicesToday } from '../offer/kinds';
import { fileRequest, publishedService } from '../requests/submit';
import { writePreference } from './contact';
import { deskByKey } from './desks';
import { writeReplyTemplate } from './reply-templates';

const TEMPLATES: readonly { desk: string; key: string; locale: 'pt-br' | 'en'; title: string; body: string }[] = [
  {
    desk: 'hr',
    key: 'received',
    locale: 'pt-br',
    title: 'Pedido recebido',
    body: 'Olá, {person_name}! Recebemos seu pedido {protocol} ({service}) e vamos responder por aqui. Qualquer dúvida, é só escrever.\n\n{agent_name}, Central de RH',
  },
  {
    desk: 'hr',
    key: 'received',
    locale: 'en',
    title: 'Request received',
    body: 'Hello {person_name}, we have received your request {protocol} ({service}) and will answer here.\n\n{agent_name}, HR desk',
  },
  {
    desk: 'hr',
    key: 'need_details',
    locale: 'pt-br',
    title: 'Precisamos de mais detalhes',
    body: 'Olá, {person_name}. Para seguir com o pedido {protocol}, pode nos contar um pouco mais? Assim que responder, retomamos.',
  },
  {
    desk: 'payroll',
    key: 'next_payslip',
    locale: 'pt-br',
    title: 'Ajuste no próximo recibo',
    body: 'Olá, {person_name}. Conferimos o pedido {protocol}: o ajuste entra no fechamento deste mês e aparece no próximo recibo.\n\n{agent_name}, Folha de pagamento',
  },
];

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const item of TEMPLATES) {
      const desk = await deskByKey(ctx, item.desk);
      if (desk) await writeReplyTemplate(ctx, desk, { key: item.key, locale: item.locale, title: item.title, body: item.body });
    }
    const manager = story.persona('manager');
    const port = people(ctx);
    const ids = await port.reports(ctx, { managerRelationshipId: manager.relationshipId, on: servicesToday(ctx), depth: 1 });
    const { service, version } = await publishedService(ctx, 'services.workplace_need');
    const notes = ['Como atualizo meu horário no cadastro?', 'Preciso revisar meu local de trabalho no cadastro.', 'Onde consulto os horários da central?'];
    for (const [index, relationshipId] of ids.slice(0, 3).entries()) {
      const requester = await port.employment(ctx, { relationshipId });
      if (!requester) continue;
      const userId = `demo-services:team:${index}`;
      await fileRequest(ctx, {
        id: story.id(`services:request:team:${index}`), service, version, answers: { details: notes[index]! },
        respondent: withActor(ctx, { kind: 'user', userId, name: userId }, [SERVICES_FOR_ME]),
        plan: { requester, subject: null, openedByPersonId: null, origin: 'portal', capture: { mode: 'respondent', personId: requester.personId, userId } },
      });
    }
    await writePreference(ctx, story.relationship('relationship:operator').personId, { method: 'via_supervisor' });
    await writePreference(ctx, story.relationship('relationship:europe-assistant').personId, { method: 'in_person', note: 'No balcão, depois do almoço.' });
  },
};
