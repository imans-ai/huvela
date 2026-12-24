/**
 * Operation group `requests`'s part of the `services` area's demo: the HR, Payroll and Employee
 * relations Desks of the defaults (Employee relations with two named members, the people manager
 * leading it), the Lisbon HR Desk with the rule per Establishment that routes the Lisbon office's
 * HR requests to it, and eleven Service Requests, each of a different person, filed through the
 * group's own write path:
 *
 * - open and unassigned (a benefits question in São Paulo);
 * - waiting for the requester (a production operator asked for a date), claimed by the HR analyst;
 * - taken at the counter for an operator with no Host User, answered, a failed phone attempt, and
 *   the Reply still in To tell;
 * - resolved (a pay question answered by the payroll analyst);
 * - on hold for a third party (a time question waiting for the time-tracking supplier);
 * - cancelled by the requester;
 * - restricted: a confidential conversation about a workload disagreement with a colleague, on
 *   the Employee relations Desk (neutral content: no harassment narrative, nobody accused);
 * - a manager's request about a report, which the report does not see;
 * - taken at the counter for a São Paulo intern;
 * - the HR analyst's own pay question, which no HR colleague with a conflict can read;
 * - a Lisbon worker's request routed to the Lisbon HR Desk, whose only named member has no Grant
 *   yet: a routing gap its lead and the HR Desk's lead see as metadata.
 *
 * The payroll analyst claims the requests she works on; the HR analyst claims hers; the people
 * manager, who leads Employee relations, assigns the confidential conversation to the HR analyst.
 *
 * The answers are recorded in each version's Collection as the person's own (the demo acts as each
 * requester with a demo user); the agents' actions are those of the story's HR analyst and payroll
 * analyst. Text a person would type is in Brazilian Portuguese.
 */
import { and, desc, eq } from 'drizzle-orm';
import type { DemoRelationship, DemoStory } from '../../../demo';
import { createTemplateFor } from '../../../kernel/documents';
import { type CommandContext, withActor, withClock } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate, TimeZone, fixedClock } from '../../../kernel/time';
import { DEFAULT_SERVICES, insertDefaultService, insertDesks } from '../desk/defaults';
import { deskByKey, writeDesk } from '../desk/desks';
import { findDeskService, writePublish, writeServiceDraft, writeServiceSettings } from '../offer/desk-services';
import { dataLocale } from '../offer/catalog';
import { SERVICES_FOR_ME, servicesToday } from '../offer/kinds';
import { writeAssignment } from './assignment';
import { transferRequest } from './changes';
import { loadRequest } from './common';
import type { AssistedChannel } from './domain/lifecycle';
import { type RequestAction, act } from './handling';
import { issueDemoLetter } from './letters';
import { requestOpinion } from './opinions';
import { closeRequest } from './level-work';
import { reopenRequest, writeRating } from './resolution';
import { routingOf, writeRouting } from './routing';
import { servicesMessage } from './schema';
import { type RequestPlan, fileRequest, publishedService } from './submit';

const facts = (relationship: DemoRelationship): EmploymentFacts => ({
  relationshipId: relationship.id,
  personId: relationship.personId,
  legalEntityId: relationship.legalEntityId,
  start: relationship.start,
  end: relationship.end,
});

async function seedLetters(ctx: CommandContext, story: DemoStory, agent: Id): Promise<void> {
  const title = 'Declaração de vínculo';
  const template = await createTemplateFor(ctx, {
    id: story.id('services:template:employment'), versionId: story.id('services:template:employment:v1'),
    code: 'services_employment_certificate', name: title, title, dataClass: 'employment',
    body: 'Declaramos que {{ person.name }} tem vínculo com {{ issuer.name }}.\n\nDeclaração nº {{ request.document_number }}. Para confirmar a emissão, entre em contato com o RH.',
  });
  const reference = { templateId: template.id, versionId: template.current!.id };
  const text = { 'pt-br': 'Declaração de vínculo', 'en': 'Employment certificate', 'es': 'Certificado laboral' };
  const locale = dataLocale(ctx);
  for (const issue of ['automatic', 'agent'] as const) {
    const code = `certificate_${issue}`;
    await insertDefaultService(ctx, {
      code, desk: 'hr', category: 'other', labels: { ...text, 'pt-br': issue === 'agent' ? 'Declaração de vínculo com atendimento' : text['pt-br'] }, summaries: text,
      terms: { form: [{ id: 'purpose', type: 'text', text, required: false }], issue, letterTemplates: { [locale]: reference } },
    });
    const { service, version } = await publishedService(ctx, `services.${code}`);
    for (const key of issue === 'automatic' ? ['operator', 'operator-4'] : ['sales-representative']) {
      const requester = await factsOf(ctx, story, key);
      const userId = `demo-services:certificate:${key}`;
      const respondent = withActor(ctx, { kind: 'user', userId, name: requesterName(story, requester.personId) }, [SERVICES_FOR_ME]);
      const row = await fileRequest(ctx, {
        id: story.id(`services:request:certificate:${key}`), service, version, answers: {}, respondent,
        plan: { requester, subject: null, openedByPersonId: null, origin: 'portal', capture: { mode: 'respondent', personId: requester.personId, userId } },
      });
      if (issue === 'agent') await issueDemoLetter(ctx, row, agent, reference.versionId);
      else if (row.state !== 'resolved') throw new Error('The demo employment certificate did not issue');
    }
  }
}

interface DemoRequest {
  readonly key: string;
  readonly service: string;
  readonly requester: string;
  readonly subject?: string;
  readonly counter?: AssistedChannel;
  readonly answers: Readonly<Record<string, string>>;
  readonly daysAgo?: number;
  readonly closed?: boolean;
  /** Who acts on it afterwards (`agent`, `payroll` or `lead`), and what they do, in order. */
  readonly steps?: readonly { readonly by: 'agent' | 'payroll' | 'requester' | 'lead'; readonly action: RequestAction | 'deliver_last_attempt' | 'claim' | 'assign_agent' }[];
}

/** The Lisbon office's Desk, and the HR Services whose Lisbon requests it receives (a rule per Establishment). */
const LISBON_DESK = 'lisbon_hr';
const LISBON_ROUTED = ['talk_to_hr', 'time_question', 'workplace_need', 'benefits_question'] as const;

const REQUESTS: readonly DemoRequest[] = [
  {
    key: 'administrator-open', service: 'benefits_question', requester: 'people-manager',
    answers: { details: 'Onde consulto o saldo do auxílio-alimentação depois da troca do cartão?' },
  },
  {
    key: 'administrator-closed', service: 'talk_to_hr', requester: 'people-manager', daysAgo: 20, closed: true,
    answers: { details: 'Preciso atualizar meu contato de emergência no cadastro. Como faço?' },
    steps: [
      { by: 'agent', action: 'claim' },
      { by: 'agent', action: { kind: 'resolve', code: 'done', body: 'O contato pode ser atualizado em Meus dados, na seção de contatos.' } },
    ],
  },
  {
    key: 'transferred', service: 'talk_to_hr', requester: 'operator-4',
    answers: { details: 'Em qual recibo aparece o ajuste do turno de sábado?' },
  },
  {
    key: 'opinion', service: 'talk_to_hr', requester: 'sales-representative',
    answers: { details: 'O formulário de mudança de turno ainda é entregue em papel?' },
  },
  {
    key: 'benefits-open',
    service: 'benefits_question',
    requester: 'sales-representative',
    daysAgo: 1,
    answers: { details: 'Gostaria de saber se posso incluir minha mãe como dependente no plano de saúde.' },
  },
  {
    key: 'benefits-overdue', service: 'benefits_question', requester: 'developer-social-name', daysAgo: 8,
    answers: { details: 'O saldo do cartão de alimentação não apareceu este mês. Podem conferir o crédito?' },
  },
  {
    key: 'operator-waiting',
    service: 'talk_to_hr',
    requester: 'operator',
    answers: { details: 'Preciso de uma declaração de que trabalho no turno da manhã para a escola do meu filho.' },
    steps: [
      { by: 'agent', action: 'claim' },
      { by: 'agent', action: { kind: 'ask', body: 'Bom dia! Para qual escola é a declaração? Pode informar o nome que deve constar no documento?' } },
    ],
  },
  {
    key: 'counter-to-tell',
    service: 'pay_question',
    requester: 'operator-3',
    counter: 'counter',
    answers: { topic: 'overtime', details: 'Atendimento no balcão: as horas extras do sábado não apareceram no último recibo.' },
    steps: [
      { by: 'payroll', action: 'claim' },
      { by: 'payroll', action: { kind: 'reply', lens: 'desk', body: 'As horas extras de sábado entram no fechamento deste mês e aparecem no próximo recibo.' } },
      { by: 'payroll', action: 'deliver_last_attempt' },
    ],
  },
  {
    key: 'pay-resolved',
    service: 'pay_question',
    requester: 'developer',
    answers: { topic: 'deductions', details: 'Apareceu um desconto de vale-transporte, mas eu não uso o benefício.' },
    steps: [
      { by: 'payroll', action: 'claim' },
      { by: 'payroll', action: { kind: 'note', body: 'Conferido no cadastro: opção pelo vale-transporte marcada por engano na admissão.' } },
      { by: 'payroll', action: { kind: 'resolve', code: 'done', body: 'Corrigimos o cadastro e o valor será devolvido no próximo pagamento.' } },
    ],
  },
  {
    key: 'time-on-hold',
    service: 'time_question',
    requester: 'marketing-coordinator',
    answers: { details: 'Minhas marcações de terça-feira não aparecem no espelho de ponto.' },
    steps: [
      { by: 'agent', action: 'claim' },
      { by: 'agent', action: { kind: 'reply', lens: 'desk', body: 'Abrimos um chamado com o fornecedor do relógio de ponto e avisamos assim que tivermos retorno.' } },
      { by: 'agent', action: { kind: 'hold', reason: 'third_party' } },
    ],
  },
  {
    key: 'need-cancelled',
    service: 'workplace_need',
    requester: 'marketing-analyst',
    answers: { details: 'A cadeira da minha estação de trabalho está quebrada.' },
    steps: [{ by: 'requester', action: { kind: 'cancel', lens: 'requester', reason: 'O time de facilities já trocou a cadeira.' } }],
  },
  {
    key: 'confidential',
    service: 'confidential_conversation',
    requester: 'sales-manager',
    answers: { details: 'Gostaria de conversar sobre uma divergência com um colega a respeito da divisão das contas da equipe.' },
    steps: [{ by: 'lead', action: 'assign_agent' }],
  },
  {
    key: 'manager-advice',
    service: 'team_member_advice',
    requester: 'production-coordinator',
    subject: 'report-of:production-coordinator',
    answers: { situation: 'Quero orientação para conversar com uma pessoa da equipe sobre a troca de turno que ela pediu.' },
  },
  {
    key: 'intern-counter',
    service: 'talk_to_hr',
    requester: 'people-intern',
    counter: 'counter',
    answers: { details: 'Atendimento no balcão: dúvida sobre a data de renovação do contrato de estágio.' },
  },
  {
    // Routed by the Lisbon rule to the Lisbon HR Desk, whose only named member has no Grant yet: a routing gap.
    key: 'lisbon-gap',
    service: 'talk_to_hr',
    requester: 'europe-representative',
    answers: { details: 'Preciso de uma declaração de vínculo para o senhorio do novo apartamento.' },
  },
  {
    key: 'agent-own',
    service: 'pay_question',
    requester: 'hr-analyst',
    daysAgo: 8,
    answers: { topic: 'salary', details: 'O reajuste do dissídio já foi aplicado no meu salário?' },
  },
];

function requesterName(story: DemoStory, personId: Id): string {
  const person = story.persons.find(item => item.id === personId);
  if (!person) throw new Error('The demo service requester must be in the cast');
  const { given, family } = person.socialName ?? person.civilName;
  return `${given} ${family}`;
}

/** The facts of a story key's relationship, or of a current direct report of one (`report-of:<key>`), through the people port. */
async function factsOf(ctx: CommandContext, story: DemoStory, key: string): Promise<EmploymentFacts> {
  if (!key.startsWith('report-of:')) return facts(story.relationship(`relationship:${key}`));
  const manager = story.relationship(`relationship:${key.slice('report-of:'.length)}`);
  const [report] = await people(ctx).reports(ctx, { managerRelationshipId: manager.id, on: servicesToday(ctx), depth: 1 });
  const found = report ? await people(ctx).employment(ctx, { relationshipId: report }) : null;
  if (!found) throw new Error(`The story has no report of ${manager.key}`);
  return found;
}

async function seedReportHistory(ctx: CommandContext, story: DemoStory, payroll: Id) {
  const cohort = ['operator', 'operator-3', 'operator-4', 'operator-5', 'developer', 'sales-representative', 'marketing-coordinator', 'marketing-analyst', 'sales-manager'];
  const { service, version } = await publishedService(ctx, 'services.pay_question');
  const today = Instant.inZone(ctx.clock.now(), TimeZone.utc).date;
  for (const months of [2, 1, 0]) {
    for (const [index, person] of cohort.entries()) {
      const requester = await factsOf(ctx, story, person);
      const id = story.id(`services:report:${months}:${person}`);
      const userId = `demo-services:report:${person}`;
      const on = LocalDate.addMonths(today, -months);
      const filedAt = Instant.startOfDay(on, TimeZone.utc);
      const opened = withClock(ctx, fixedClock(filedAt));
      const respondent = withActor(opened, { kind: 'user', userId, name: requesterName(story, requester.personId) }, [SERVICES_FOR_ME]);
      const row = await fileRequest(opened, { id, service, version, respondent,
        answers: { topic: 'salary', details: 'Onde vejo o valor do reajuste no meu recibo?' },
        plan: { requester, subject: null, openedByPersonId: null, origin: 'portal', capture: { mode: 'respondent', personId: requester.personId, userId } },
      });
      const answerAt = Instant.plus(filedAt, Duration.hours(months === 0 || index < 6 ? 2 : 72));
      const handled = withClock(ctx, fixedClock(answerAt > ctx.clock.now() ? ctx.clock.now() : answerAt));
      const resolved = await act(handled, row, payroll, { kind: 'resolve', code: 'done', body: 'O reajuste aparece na linha de salário-base do recibo.' });
      if (resolved.reopenUntil) await writeRating(handled, resolved, { value: index < 7 ? 'satisfied' : 'not_satisfied' });
      if (resolved.reopenUntil && resolved.reopenUntil <= ctx.clock.now()) {
        await closeRequest(withClock(ctx, fixedClock(resolved.reopenUntil)), await loadRequest(ctx, row.id, { lock: true }), resolved.reopenUntil);
      }
    }
  }
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await insertDesks(ctx);
    const plant = story.establishment('establishment:manaus').id;
    for (const item of [
      { code: 'plant_shift_help', label: 'Dúvida sobre o turno', question: 'Qual é a sua dúvida sobre o turno?' },
      { code: 'plant_transport_help', label: 'Dúvida sobre o transporte da fábrica', question: 'Qual é a sua dúvida sobre o transporte?' },
    ]) {
      const key = `services.${item.code}`;
      if (await findDeskService(ctx, key)) continue;
      await writeServiceDraft(ctx, { key, terms: { kiosk: true, form: [{ id: 'question', type: 'text', text: { 'pt-br': item.question } }] } });
      await writeServiceSettings(ctx, {
        key, labels: { 'pt-br': item.label }, deskKey: 'hr', audience: { groups: [[{ kind: 'establishment', values: [plant] }]] },
      });
      await writePublish(ctx, { key });
    }
    for (const item of DEFAULT_SERVICES) {
      const targets = item.code === 'pay_question' || item.code === 'benefits_question' ? { firstResponseDays: 1, resolutionDays: 3 } : null;
      await insertDefaultService(ctx, targets ? { ...item, terms: { ...item.terms, targets } } : item);
      if (targets) {
        const { service, version } = await publishedService(ctx, `services.${item.code}`);
        if (!version.terms.targets) {
          await writeServiceDraft(ctx, { key: service.key, terms: { ...version.terms, targets } });
          await writePublish(ctx, { key: service.key });
        }
      }
    }
    const lead = story.relationship('relationship:people-manager');
    const agent = story.persona('hr_generalist');
    const payroll = story.persona('payroll_analyst');
    const relations = await deskByKey(ctx, 'employee_relations');
    if (relations) {
      await writeDesk(ctx, {
        key: relations.key,
        name: relations.name,
        profiles: relations.profileKeys,
        members: [lead.personId, agent.personId],
        leads: [lead.personId],
        fallback: relations.fallback,
      });
    }
    const hr = await deskByKey(ctx, 'hr');
    if (hr) await writeDesk(ctx, { key: hr.key, name: hr.name, profiles: hr.profileKeys, members: hr.memberPersonIds, leads: [lead.personId], fallback: hr.fallback });
    // The Lisbon office's HR Desk: its one named member, the office assistant, has no Grant yet.
    const lisbonContact = story.relationship('relationship:europe-assistant');
    if (!(await deskByKey(ctx, LISBON_DESK))) {
      await writeDesk(ctx, { key: LISBON_DESK, name: 'RH Lisboa', profiles: ['hr_generalist'], members: [lisbonContact.personId], leads: [lisbonContact.personId], fallback: false });
    }
    const lisbon = story.establishment('establishment:lisboa').id;
    for (const code of LISBON_ROUTED) {
      const routed = await findDeskService(ctx, `services.${code}`);
      if (routed && !(await routingOf(ctx, routed.id))) await writeRouting(ctx, { serviceKey: routed.key, rules: [{ when: { establishmentId: lisbon }, desk: LISBON_DESK }] });
    }

    for (const item of REQUESTS) {
      const { service, version } = await publishedService(ctx, `services.${item.service}`);
      const requester = await factsOf(ctx, story, item.requester);
      const subject = item.subject ? await factsOf(ctx, story, item.subject) : null;
      const respondentUser = `demo-services:${item.key}`;
      const counterAgent = item.counter ? agent.personId : null;
      const plan: RequestPlan = {
        requester,
        subject,
        openedByPersonId: counterAgent,
        origin: item.counter ?? 'portal',
        capture: { mode: 'respondent', personId: requester.personId, userId: respondentUser },
      };
      const respondent = withActor(ctx, { kind: 'user', userId: respondentUser, name: requesterName(story, requester.personId) }, [SERVICES_FOR_ME]);
      const submitting = item.daysAgo ? withClock(ctx, fixedClock(Instant.minus(ctx.clock.now(), Duration.hours(24 * item.daysAgo)))) : ctx;
      let row = await fileRequest(submitting, { service, version, plan, answers: item.answers, id: story.id(`services:request:${item.key}`), respondent });
      if (item.key === 'transferred') row = await transferRequest(ctx, row, agent.personId, 'services.pay_question');
      if (item.key === 'opinion') await requestOpinion(ctx, row, agent.personId, story.persona('employee').personId, 'O formulário de mudança de turno ainda é entregue em papel?', story.id('services:opinion:shift-form'));
      for (const step of item.steps ?? []) {
        const handling = item.closed ? submitting : ctx;
        const actor: Id = step.by === 'payroll' ? payroll.personId : step.by === 'agent' ? agent.personId : step.by === 'lead' ? lead.personId : requester.personId;
        row = await loadRequest(ctx, row.id, { lock: true });
        if (step.action === 'claim') {
          row = await writeAssignment(handling, row, { personId: actor, actor, by: 'claim' });
          continue;
        }
        if (step.action === 'assign_agent') {
          row = await writeAssignment(ctx, row, { personId: agent.personId, actor, by: 'lead' });
          continue;
        }
        if (step.action === 'deliver_last_attempt') {
          const [last] = await ctx.tx.select({ id: servicesMessage.id }).from(servicesMessage)
            .where(and(eq(servicesMessage.organizationId, ctx.organization.id), eq(servicesMessage.requestId, row.id), eq(servicesMessage.kind, 'reply')))
            .orderBy(desc(servicesMessage.postedAt))
            .limit(1);
          if (last) row = await act(ctx, row, actor, { kind: 'deliver', messageId: last.id, method: 'phone', outcome: 'attempted' });
          continue;
        }
        row = await act(handling, row, actor, step.action);
      }
      if (item.closed && row.reopenUntil && row.reopenUntil <= ctx.clock.now()) {
        await closeRequest(withClock(ctx, fixedClock(row.reopenUntil)), row, row.reopenUntil);
      }
      if (item.key === 'pay-resolved') {
        await reopenRequest(ctx, row, 'Ainda ficou uma dúvida sobre a devolução.');
        await act(ctx, await loadRequest(ctx, row.id, { lock: true }), payroll.personId, {
          kind: 'resolve', code: 'done', body: 'A devolução vai aparecer como ajuste no próximo recibo.',
        });
      }
    }
    await seedLetters(ctx, story, agent.personId);
    await seedReportHistory(ctx, story, payroll.personId);
  },
};
