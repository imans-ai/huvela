/**
 * Reference defaults of operation group `desk` of the `services` area (ADR 0091), joined by the
 * area's `defaults.ts`. They sit in this group because the Desks come first and the Desk Services
 * name them.
 *
 * - The HR generalist and payroll analyst reference profiles gain `huvela.services.handle`: their
 *   holders may be Desk Agents. The administrator gains nothing here: it is never an agent.
 * - Desks: HR (the HR generalist profile; the Organization's fallback Desk), Payroll (the payroll
 *   analyst profile) and Employee relations (the HR generalist profile with an empty member list,
 *   so its Services show as a routing gap until someone is named: uncovered is the default, never
 *   "everyone in HR").
 * - Desk Services, published: "Talk to HR" (cannot be retired, always last), "Question about my
 *   pay" (`payroll_financial`, open to former workers too), "Question about my time records"
 *   (`time`), "A need at my workplace" (the manager sees its status), "Benefits question",
 *   "Confidential conversation with HR" (restricted, Employee relations) and, for managers,
 *   "Advice about a team member" (about a report, who does not see it; restricted). No employment
 *   letter Service is among them: issuing a letter needs a template the Organization chooses.
 *
 * Insert only: a Desk or a Service the Organization already has is left as it is.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import { defineDefaults } from '../../../kernel/seeding';
import { dataLocale } from '../offer/catalog';
import type { LabelLocale, ServiceCategory, ServiceLabels } from '../offer/domain/catalog';
import { findDeskService, writePublish, writeServiceDraft, writeServiceSettings } from '../offer/desk-services';
import { deskByKey, writeDesk } from './desks';
import { SERVICES_HANDLE } from './kinds';

type Texts = Record<LabelLocale, string>;

const DESKS: readonly { key: string; name: Texts; profiles: readonly string[]; members: readonly never[] | null; fallback: boolean }[] = [
  { key: 'hr', name: { 'pt-br': 'Central de RH', 'en': 'HR desk', 'es': 'Central de RR. HH.' }, profiles: ['hr_generalist'], members: null, fallback: true },
  { key: 'payroll', name: { 'pt-br': 'Folha de pagamento', 'en': 'Payroll', 'es': 'Nómina' }, profiles: ['payroll_analyst'], members: null, fallback: false },
  {
    key: 'employee_relations',
    name: { 'pt-br': 'Relações com colaboradores', 'en': 'Employee relations', 'es': 'Relaciones con el personal' },
    profiles: ['hr_generalist'],
    members: [],
    fallback: false,
  },
];

const details = (id: string, text: Texts) => ({ id, type: 'text', text, maxLength: 5000 });

interface DefaultService {
  readonly code: string;
  readonly desk: string;
  readonly category: ServiceCategory;
  readonly labels: ServiceLabels;
  readonly summaries: ServiceLabels;
  readonly terms: Readonly<Record<string, unknown>>;
  readonly retirable?: boolean;
  readonly last?: boolean;
}

const HOW_CAN_WE_HELP: Texts = { 'pt-br': 'Como podemos ajudar?', 'en': 'How can we help?', 'es': '¿Cómo podemos ayudar?' };
const TELL_US_MORE: Texts = { 'pt-br': 'Conte com suas palavras', 'en': 'Tell us in your own words', 'es': 'Cuéntenos con sus palabras' };

export const DEFAULT_SERVICES: readonly DefaultService[] = [
  {
    code: 'pay_question',
    desk: 'payroll',
    category: 'pay',
    labels: { 'pt-br': 'Dúvida sobre meu pagamento', 'en': 'Question about my pay', 'es': 'Duda sobre mi pago' },
    summaries: { 'pt-br': 'A equipe da folha responde sobre salário, descontos e recibos.', 'en': 'The payroll team answers about salary, deductions and payslips.', 'es': 'El equipo de nómina responde sobre salario, descuentos y recibos.' },
    terms: {
      form: [
        {
          id: 'topic',
          type: 'single_choice',
          text: { 'pt-br': 'Sobre o que é a dúvida?', 'en': 'What is it about?', 'es': '¿Sobre qué es la duda?' },
          options: [
            { id: 'salary', text: { 'pt-br': 'Salário', 'en': 'Salary', 'es': 'Salario' } },
            { id: 'deductions', text: { 'pt-br': 'Descontos', 'en': 'Deductions', 'es': 'Descuentos' } },
            { id: 'overtime', text: { 'pt-br': 'Horas extras', 'en': 'Overtime', 'es': 'Horas extra' } },
            { id: 'other', text: { 'pt-br': 'Outro assunto', 'en': 'Something else', 'es': 'Otro tema' } },
          ],
        },
        details('details', TELL_US_MORE),
      ],
      dataClass: 'payroll_financial',
      openers: ['self', 'agent_on_behalf'],
      stages: ['worker', 'former'],
    },
  },
  {
    code: 'time_question',
    desk: 'hr',
    category: 'time_off',
    labels: { 'pt-br': 'Dúvida sobre meus registros de ponto', 'en': 'Question about my time records', 'es': 'Duda sobre mis registros de jornada' },
    summaries: { 'pt-br': 'Para entender um registro. Para corrigir uma marcação, use a correção de ponto.', 'en': 'To understand a record. To correct a punch, use the time correction.', 'es': 'Para entender un registro. Para corregir un fichaje, use la corrección de jornada.' },
    terms: { form: [details('details', HOW_CAN_WE_HELP)], dataClass: 'time', openers: ['self', 'agent_on_behalf'] },
  },
  {
    code: 'workplace_need',
    desk: 'hr',
    category: 'other',
    labels: { 'pt-br': 'Uma necessidade no meu local de trabalho', 'en': 'A need at my workplace', 'es': 'Una necesidad en mi lugar de trabajo' },
    summaries: { 'pt-br': 'Seu gestor vê apenas que existe um pedido e em que estado está.', 'en': 'Your manager sees only that there is a request and where it stands.', 'es': 'Su responsable ve solo que existe una solicitud y en qué estado está.' },
    terms: { form: [details('details', HOW_CAN_WE_HELP)], dataClass: 'employment', openers: ['self', 'agent_on_behalf', 'manager_on_behalf'], managerSees: 'status' },
  },
  {
    code: 'benefits_question',
    desk: 'hr',
    category: 'pay',
    labels: { 'pt-br': 'Dúvida sobre benefícios', 'en': 'Benefits question', 'es': 'Duda sobre beneficios' },
    summaries: { 'pt-br': 'Vale-refeição, plano de saúde e outros benefícios.', 'en': 'Meal allowance, health plan and other benefits.', 'es': 'Vale de comida, seguro médico y otros beneficios.' },
    terms: { form: [details('details', HOW_CAN_WE_HELP)], dataClass: 'employment', openers: ['self', 'agent_on_behalf'] },
  },
  {
    code: 'confidential_conversation',
    desk: 'employee_relations',
    category: 'other',
    labels: { 'pt-br': 'Conversa confidencial com o RH', 'en': 'Confidential conversation with HR', 'es': 'Conversación confidencial con RR. HH.' },
    summaries: {
      'pt-br': 'Só as pessoas nomeadas da central leem. Não é anônimo: para denúncias, use o canal de ética.',
      'en': 'Only the named people of the desk read it. It is not anonymous: for reports, use the ethics channel.',
      'es': 'Solo las personas nombradas de la central la leen. No es anónima: para denuncias, use el canal de ética.',
    },
    terms: { form: [details('details', TELL_US_MORE)], dataClass: 'employment', restricted: true, openers: ['self', 'agent_on_behalf'] },
  },
  {
    code: 'team_member_advice',
    desk: 'employee_relations',
    category: 'team',
    labels: { 'pt-br': 'Orientação sobre um membro da equipe', 'en': 'Advice about a team member', 'es': 'Orientación sobre un miembro del equipo' },
    summaries: { 'pt-br': 'Para gestores. A pessoa não vê este pedido.', 'en': 'For managers. The person does not see this request.', 'es': 'Para responsables. La persona no ve esta solicitud.' },
    terms: {
      form: [details('situation', { 'pt-br': 'Descreva a situação, sem detalhes de saúde ou família', 'en': 'Describe the situation, without health or family details', 'es': 'Describa la situación, sin detalles de salud o familia' })],
      dataClass: 'employment',
      restricted: true,
      openers: ['manager_about'],
      subjectSees: false,
    },
  },
  {
    code: 'talk_to_hr',
    desk: 'hr',
    category: 'other',
    labels: { 'pt-br': 'Falar com o RH', 'en': 'Talk to HR', 'es': 'Hablar con RR. HH.' },
    summaries: { 'pt-br': 'Para o que não está na lista.', 'en': 'For anything not on the list.', 'es': 'Para lo que no está en la lista.' },
    terms: { form: [details('details', HOW_CAN_WE_HELP)], dataClass: 'employment', openers: ['self', 'agent_on_behalf'] },
    retirable: false,
    last: true,
  },
];

/** Creates the default Desks the Organization does not have. */
export async function insertDesks(ctx: CommandContext): Promise<void> {
  const locale = dataLocale(ctx);
  for (const desk of DESKS) {
    if (await deskByKey(ctx, desk.key)) continue;
    await writeDesk(ctx, { key: desk.key, name: desk.name[locale], profiles: desk.profiles, members: desk.members, leads: [], fallback: desk.fallback });
  }
}

/** Creates, sets and publishes one default Desk Service, unless the Organization has it. */
export async function insertDefaultService(ctx: CommandContext, item: DefaultService): Promise<void> {
  const key = `services.${item.code}`;
  if (await findDeskService(ctx, key)) return;
  await writeServiceDraft(ctx, { key, terms: item.terms, retirable: item.retirable ?? true, last: item.last ?? false });
  await writeServiceSettings(ctx, { key, labels: item.labels, summaries: item.summaries, category: item.category, deskKey: item.desk });
  await writePublish(ctx, { key });
}

export const defaults = defineDefaults([
  ...[
    extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [SERVICES_HANDLE] }),
    extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: [SERVICES_HANDLE] }),
  ].map(item => ({ ...item, key: `desk.${item.key}` })),
  {
    key: 'desk.desks',
    version: 1,
    insert: insertDesks,
  },
  {
    key: 'desk.services',
    version: 1,
    async insert(ctx: CommandContext) {
      for (const item of DEFAULT_SERVICES) await insertDefaultService(ctx, item);
    },
  },
]);
