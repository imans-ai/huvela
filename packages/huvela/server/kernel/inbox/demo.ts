/**
 * The `inbox` kernel module's part of the shared demo story. The Inbox owns no facts: it shows what
 * the approvals, tasks and documents seeds leave pending. What they leave is:
 *
 * - approval steps for the manager, the HR generalist and the administrator personas (approvals);
 * - a Task for the HR generalist persona, overdue (tasks: the newcomer's onboarding);
 * - an Acceptance for the employee persona (documents: the code of conduct).
 *
 * So that every persona has a Task too, this seed starts one Checklist through the tasks module's
 * entry point: the yearly review of the employee persona's registration data, with a Task for the
 * employee (confirm their data), their line manager (the manager persona), the payroll analysts
 * (check the bank details, already overdue) and the administrators (review the accesses). Where the
 * people port does not answer from the cast (a test's empty port), nothing is started.
 *
 * It also asks the employee persona, through the Inbox's own acknowledgement source, to see a notice
 * of their Establishment (the canteen's new opening hours): an Inbox Acknowledgement they clear
 * with "seen".
 *
 * The manager persona's Inbox is the one the split view is shown with: at least fifteen items in
 * every urgency group. Through the approvals entry point it opens six expense claims of her team
 * for her to decide (two past their due day, the rest due this week, every one approvable without
 * input, so the bulk bar shows), and names her Substitute of the plant manager, so a claim of the
 * plant's assistant waits for her on his behalf. Through the tasks entry point it starts the
 * production coordination routine about one of her operators, with Tasks overdue, due today, this
 * week and later; and it asks her to see two notices of the plant.
 *
 * With every seed loaded, the personas' Inboxes hold: the employee a Task, an Acceptance and an
 * Inbox Acknowledgement; the manager approval steps, Tasks and Inbox Acknowledgements; the HR
 * generalist and the administrator approval steps and Tasks (they accepted the code of conduct in
 * the documents seed); the payroll analyst a Task and an Acceptance (no demo route asks them to
 * decide).
 *
 * Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import { type DemoSeed, type DemoStory, at } from '../../demo';
import { demoExpenseType, openCase, setSubstitute } from '../approvals';
import { HuvelaError } from '../errors';
import type { CommandContext } from '../http';
import { requestAcknowledgement } from './acknowledgements';
import { type TaskTemplateDefinition, instantiateChecklist, publishTemplateVersion, taskListKind } from '../tasks';

const after = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'after' }) as const;
const before = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'before' }) as const;

const DATA_REVIEW: TaskTemplateDefinition = {
  items: [
    {
      key: 'confirm',
      title: 'Conferir e confirmar os seus dados cadastrais',
      description: 'Endereço, contatos de emergência e dependentes.',
      owner: { kind: 'participant', role: 'employee' },
      due: after(0),
      evidence: { kind: 'confirmation' },
    },
    {
      key: 'manager',
      title: 'Confirmar cargo, unidade e jornada da pessoa',
      owner: { kind: 'line_manager', level: 1 },
      due: before(1),
      evidence: { kind: 'confirmation' },
    },
    {
      key: 'bank',
      title: 'Conferir os dados bancários para a folha',
      owner: { kind: 'profile_holders', profile: 'payroll_analyst' },
      due: before(7),
      evidence: { kind: 'confirmation' },
    },
    {
      key: 'access',
      title: 'Revisar os acessos aos sistemas',
      owner: { kind: 'profile_holders', profile: 'administrator' },
      due: after(10),
      evidence: { kind: 'none' },
    },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

async function dataReview(ctx: CommandContext, story: DemoStory): Promise<void> {
  const version = await publishTemplateVersion(ctx, {
    id: story.id('inbox:template:data-review'),
    key: 'people.data_review',
    name: 'Revisão anual dos dados cadastrais',
    definition: DATA_REVIEW,
    note: 'Modelo de demonstração da caixa de pendências.',
  });
  const employee = story.persona('employee');
  const relationship = story.relationship(employee.relationshipKey);
  const listId = story.id('inbox:list:data-review-employee');
  try {
    await instantiateChecklist(ctx, {
      id: listId,
      templateVersionId: version.id,
      anchor: story.date({ days: 3 }),
      subject: { kind: taskListKind, id: listId, relationshipId: relationship.id },
      participants: { employee: [{ personId: employee.personId, userId: null }] },
    });
  }
  catch (error) {
    if (HuvelaError.is(error, 'invalid_input')) return;
    throw error;
  }
}

/** A notice of the employee persona's Establishment that asks only to be seen. */
async function canteenNotice(ctx: CommandContext, story: DemoStory): Promise<void> {
  const employee = story.persona('employee');
  const relationship = story.relationship(employee.relationshipKey);
  await requestAcknowledgement(ctx, {
    key: 'inbox.establishment_notice',
    subject: { kind: 'establishment', id: relationship.establishmentId, legalEntityId: relationship.legalEntityId },
    recipients: [employee.personId],
    title: 'O refeitório passa a abrir às 11h a partir de segunda-feira',
  });
}

const relationshipKey = (slug: string) => `relationship:${slug}`;

interface TeamClaim {
  readonly key: string;
  readonly requester: string;
  readonly amount: number;
  readonly category: string;
  /** How many days ago it was opened; its manager stage falls due three business days later. */
  readonly daysAgo: number;
}

/** The manager persona's team asks; the plant's assistant asks the plant manager, whom she stands in for. */
const TEAM_CLAIMS: readonly TeamClaim[] = [
  { key: 'operator-2-gloves', requester: 'operator-2', amount: 95, category: 'safety_equipment', daysAgo: 8 },
  { key: 'operator-3-night-taxi', requester: 'operator-3', amount: 72, category: 'travel', daysAgo: 7 },
  { key: 'shift-leader-day-course', requester: 'shift-leader-day', amount: 640, category: 'training', daysAgo: 2 },
  { key: 'operator-4-uniform', requester: 'operator-4', amount: 130, category: 'safety_equipment', daysAgo: 1 },
  { key: 'shift-leader-night-meal', requester: 'shift-leader-night', amount: 48, category: 'meals', daysAgo: 0 },
  { key: 'plant-assistant-supplies', requester: 'plant-assistant', amount: 210, category: 'equipment', daysAgo: 1 },
];

async function teamClaim(ctx: CommandContext, story: DemoStory, input: TeamClaim): Promise<void> {
  const relationship = story.relationship(relationshipKey(input.requester));
  const open = (writer: CommandContext) => openCase(writer, {
    id: story.id(`inbox:case:${input.key}`),
    requestType: demoExpenseType.key,
    subject: {
      kind: demoExpenseType.subjectKind,
      id: story.id(`inbox:request:${input.key}`),
      personId: relationship.personId,
      relationshipId: relationship.id,
      legalEntityId: relationship.legalEntityId,
    },
    revision: '1',
    facts: { amount: input.amount, category: input.category },
    requesterPersonId: relationship.personId,
  });
  if (input.daysAgo > 0) await at(ctx, story.date({ days: -input.daysAgo }), open);
  else await open(ctx);
}

/**
 * The manager persona stands in for the plant manager for ten days. Where the session may not name
 * a Substitute for someone else, or the people port does not answer from the cast (a test's empty
 * port), nobody is named and the plant's claim waits for him alone.
 */
async function standIn(ctx: CommandContext, story: DemoStory): Promise<void> {
  try {
    await setSubstitute(ctx, {
      id: story.id('inbox:substitute:plant-manager'),
      approverPersonId: story.relationship(relationshipKey('plant-manager')).personId,
      substitutePersonId: story.persona('manager').personId,
      from: story.date({ days: -1 }),
      to: story.date({ days: 9 }),
      requestTypes: [demoExpenseType.key],
      reason: 'O gerente da fábrica está em viagem; a coordenadora de produção cobre os reembolsos dele.',
    });
  }
  catch (error) {
    if (!HuvelaError.is(error, 'no_permission') && !HuvelaError.is(error, 'invalid_input')) throw error;
  }
}

const ROUTINE: TaskTemplateDefinition = {
  items: [
    {
      key: 'ppe',
      title: 'Conferir a entrega dos EPIs do turno',
      owner: { kind: 'line_manager', level: 1 },
      due: before(2),
      evidence: { kind: 'confirmation' },
    },
    {
      key: 'overtime',
      title: 'Aprovar a escala de horas extras da semana',
      owner: { kind: 'line_manager', level: 1 },
      due: after(0),
      evidence: { kind: 'confirmation' },
    },
    {
      key: 'probation',
      title: 'Registrar a conversa de fim de experiência',
      owner: { kind: 'line_manager', level: 1 },
      due: after(0),
      evidence: { kind: 'none' },
    },
    {
      key: 'training',
      title: 'Agendar o treinamento de segurança em máquinas',
      owner: { kind: 'line_manager', level: 1 },
      due: after(4),
      evidence: { kind: 'none' },
    },
    {
      key: 'vacation',
      title: 'Revisar o planejamento de férias da equipe',
      owner: { kind: 'line_manager', level: 1 },
      due: after(20),
      evidence: { kind: 'none' },
    },
    {
      key: 'assessment',
      title: 'Preparar a avaliação semestral da operadora',
      owner: { kind: 'line_manager', level: 1 },
      due: after(35),
      evidence: { kind: 'none' },
    },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

/** The production coordination routine about one of the manager persona's operators, anchored today. */
async function teamRoutine(ctx: CommandContext, story: DemoStory): Promise<void> {
  const version = await publishTemplateVersion(ctx, {
    id: story.id('inbox:template:team-routine'),
    key: 'inbox.team_routine',
    name: 'Rotina da coordenação de produção',
    definition: ROUTINE,
    note: 'Modelo de demonstração da caixa de pendências da gestora.',
  });
  const relationship = story.relationship(relationshipKey('operator-4'));
  const listId = story.id('inbox:list:team-routine-operator-4');
  try {
    await instantiateChecklist(ctx, {
      id: listId,
      templateVersionId: version.id,
      anchor: story.date({ days: 0 }),
      subject: { kind: taskListKind, id: listId, relationshipId: relationship.id },
    });
  }
  catch (error) {
    if (HuvelaError.is(error, 'invalid_input')) return;
    throw error;
  }
}

/** Two notices of the plant for the manager persona, which ask only to be seen. */
async function plantNotices(ctx: CommandContext, story: DemoStory): Promise<void> {
  const manager = story.persona('manager');
  const relationship = story.relationship(manager.relationshipKey);
  const subject = { kind: 'establishment', id: relationship.establishmentId, legalEntityId: relationship.legalEntityId };
  await requestAcknowledgement(ctx, {
    key: 'inbox.shift_schedule_notice',
    subject,
    recipients: [manager.personId],
    title: 'A nova escala de turnos da fábrica vale a partir do dia 1º',
  });
  await requestAcknowledgement(ctx, {
    key: 'inbox.line_stop_notice',
    subject,
    recipients: [manager.personId],
    title: 'Parada programada da linha 2 para manutenção na sexta-feira',
  });
}

export const demo: DemoSeed = {
  dependsOn: ['structure', 'access', 'approvals', 'tasks', 'documents'],
  async seed(ctx, story) {
    await dataReview(ctx, story);
    await canteenNotice(ctx, story);
    await standIn(ctx, story);
    for (const claim of TEAM_CLAIMS) await teamClaim(ctx, story, claim);
    await teamRoutine(ctx, story);
    await plantNotices(ctx, story);
  },
};
