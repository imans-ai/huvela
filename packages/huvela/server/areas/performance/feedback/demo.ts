/**
 * Operation group `feedback`'s part of the `performance` area's demo: a dozen Feedback items over
 * six months between the personas and their colleagues, and two Feedback Requests, written through
 * the entry point by the personas themselves, each on its own day before the anchor.
 *
 * - Both visibilities: the manager persona reads what was sent to her reports "recipient and
 *   manager", and nothing of what was sent to them alone.
 * - Both frameworks and plain text; three items cite a Competency (a Company Value) when the library
 *   has it. None cites a goal: goals are read through a port that is not wired yet.
 * - One item edited before it was opened, one withdrawn by its author, one reported by its recipient
 *   and waiting in the moderation queue, one archived, one to a plant worker without a user account
 *   (who will read it once they get access), and items the employee persona has not opened yet.
 * - The employee persona's request about themselves: one invitation answered, one declined with a
 *   reason, one expired. The manager persona's request about a report, still open.
 *
 * Text a person would type is in Brazilian Portuguese, factual and kind; nothing reads as a
 * judgement on a person.
 */
import { type DemoSeed, type DemoStory, type PersonaCode, asPersona, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { PERFORMANCE_PARTICIPATE } from '../templates/common';
import {
  type SendFeedbackInput, archiveFeedback, editFeedback, feedbackOptions, feedbackRecipient, openFeedback, sendFeedback, withdrawFeedback,
} from './feedback';
import { reportFeedback } from './moderation';
import { declineRequest, myRequests, requestFeedback } from './requests';

type Step<T> = (as: CommandContext) => Promise<T>;

interface DemoItem {
  readonly key: string;
  readonly author: PersonaCode;
  /** The recipient's relationship key. */
  readonly to: string;
  readonly day: number;
  readonly input: Omit<SendFeedbackInput, 'recipientPersonId' | 'newId'>;
  /** A Competency code to cite, when the library has it. */
  readonly competency?: string;
}

const ITEMS: readonly DemoItem[] = [
  {
    key: 'manager-to-employee-shift',
    author: 'manager',
    to: 'operator',
    day: -170,
    input: {
      framework: 'sbi',
      visibility: 'recipient_and_manager',
      body: {
        situation: 'Na troca de turno de terça-feira, com a linha 2 parada.',
        behaviour: 'Você passou o status para o turno da noite por escrito e conferiu o checklist com o líder.',
        impact: 'A linha voltou sem retrabalho e ninguém precisou ligar para confirmar nada.',
      },
    },
    competency: 'TRABALHO-EQUIPE',
  },
  {
    key: 'hr-to-payroll',
    author: 'hr_generalist',
    to: 'payroll-analyst',
    day: -150,
    input: {
      framework: 'start_stop_continue',
      body: { start: 'Compartilhar o calendário de fechamento uma semana antes.', continue: 'Responder as dúvidas dos gestores no mesmo dia.' },
    },
  },
  {
    key: 'payroll-to-hr',
    author: 'payroll_analyst',
    to: 'hr-analyst',
    day: -120,
    input: { framework: 'none', body: { text: 'Obrigada por revisar comigo os perfis de acesso da folha. O passo a passo que você escreveu ajudou muito.' } },
    competency: 'COMUNICACAO',
  },
  {
    key: 'administrator-to-manager',
    author: 'administrator',
    to: 'production-coordinator',
    day: -100,
    input: {
      framework: 'sbi',
      visibility: 'recipient_and_manager',
      body: {
        situation: 'Na apresentação do plano de segurança para a diretoria.',
        behaviour: 'Você trouxe os números da planta e explicou cada ação com exemplos do dia a dia.',
        impact: 'O plano foi aprovado na mesma reunião.',
      },
    },
  },
  {
    key: 'employee-to-manager',
    author: 'employee',
    to: 'production-coordinator',
    day: -90,
    input: { framework: 'none', body: { text: 'Gostei de você ter explicado o motivo da mudança de escala antes de publicar.' } },
  },
  {
    key: 'approver-to-payroll',
    author: 'payroll_approver',
    to: 'payroll-analyst',
    day: -75,
    input: {
      framework: 'start_stop_continue',
      visibility: 'recipient_and_manager',
      body: { stop: 'Esperar o último dia para pedir os relatórios de horas.', continue: 'Documentar as conferências do 13º.' },
    },
  },
  {
    key: 'manager-to-shift-leader',
    author: 'manager',
    to: 'shift-leader-day',
    day: -60,
    input: { framework: 'none', visibility: 'recipient_and_manager', body: { text: 'Obrigada por treinar os dois operadores novos no posto de embalagem.' } },
  },
  {
    key: 'administrator-to-hr',
    author: 'administrator',
    to: 'hr-analyst',
    day: -45,
    input: {
      framework: 'sbi',
      visibility: 'recipient_and_manager',
      body: { situation: 'No treinamento de novos gestores.', behaviour: 'Você preparou exemplos reais e anônimos de cada situação.', impact: 'As perguntas do grupo foram muito mais práticas.' },
    },
  },
  {
    key: 'hr-to-employee',
    author: 'hr_generalist',
    to: 'operator',
    day: -30,
    input: { framework: 'none', visibility: 'recipient_and_manager', body: { text: 'Seu relato sobre o piso molhado na doca ajudou a ajustar a limpeza do turno.' } },
    competency: 'OPERACAO-SEGURA',
  },
  {
    key: 'employee-to-shift-leader',
    author: 'employee',
    to: 'shift-leader-day',
    day: -20,
    input: { framework: 'start_stop_continue', body: { continue: 'Avisar no grupo quando a manutenção libera a máquina.' } },
  },
  {
    key: 'payroll-to-approver-withdrawn',
    author: 'payroll_analyst',
    to: 'people-payroll-coordinator',
    day: -14,
    input: { framework: 'none', body: { text: 'Obrigada pela ajuda com o fechamento.' } },
  },
  {
    key: 'hr-to-administrator',
    author: 'hr_generalist',
    to: 'people-manager',
    day: -12,
    input: { framework: 'none', body: { text: 'Seu resumo das dúvidas na oficina de integração ajudou a equipe a atualizar o roteiro de boas-vindas.' } },
  },
  {
    key: 'approver-to-employee-reported',
    author: 'payroll_approver',
    to: 'operator',
    day: -8,
    input: { framework: 'none', body: { text: 'Vi que o seu cartão de ponto teve ajustes este mês; confira com o RH se está tudo certo.' } },
  },
];

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const personOf = (key: string): Id => story.relationship(`relationship:${key}`).personId;
  const as = <T>(persona: PersonaCode, day: number, step: Step<T>) => at(ctx, story.date({ days: day }), past =>
    asPersona(past, { story, persona, permissions: [PERFORMANCE_PARTICIPATE] }, step));

  const options = await as('employee', -180, actor => feedbackOptions(actor, {}));
  const competencyOf = (code: string | undefined): Id | null => (code ? options?.competencies.find(entry => entry.code === code)?.versionId ?? null : null);

  const sent = new Map<string, { id: Id; version: number }>();
  for (const item of ITEMS) {
    const done = await as(item.author, item.day, actor => sendFeedback(actor, {
      ...item.input,
      recipientPersonId: personOf(item.to),
      competencyVersionId: competencyOf(item.competency),
      newId: story.id(`performance:feedback:${item.key}`),
    }));
    if (done) sent.set(item.key, { id: done.id, version: done.version });
  }

  // The recipients open most of what they received; the employee persona leaves the newest unread.
  const opens: readonly [PersonaCode, string, number][] = [
    ['employee', 'manager-to-employee-shift', -168],
    ['payroll_analyst', 'hr-to-payroll', -149],
    ['hr_generalist', 'payroll-to-hr', -118],
    ['manager', 'administrator-to-manager', -99],
    ['manager', 'employee-to-manager', -89],
    ['payroll_analyst', 'approver-to-payroll', -74],
    ['hr_generalist', 'administrator-to-hr', -44],
    ['employee', 'approver-to-employee-reported', -7],
  ];
  for (const [persona, key, day] of opens) {
    const item = sent.get(key);
    if (item) await as(persona, day, actor => openFeedback(actor, { feedbackId: item.id }));
  }

  // Edited before it was opened; then the recipient archives an older one.
  const edited = sent.get('employee-to-shift-leader');
  if (edited) {
    await as('employee', -19, actor => editFeedback(actor, {
      feedbackId: edited.id,
      body: { continue: 'Avisar no grupo do turno quando a manutenção libera a máquina.' },
    }, { expectedVersion: edited.version }));
  }
  const archived = sent.get('hr-to-payroll');
  if (archived) await as('payroll_analyst', -60, actor => archiveFeedback(actor, { feedbackId: archived.id }));

  // Withdrawn by its author: hidden from everyone.
  const withdrawn = sent.get('payroll-to-approver-withdrawn');
  if (withdrawn) await as('payroll_analyst', -13, actor => withdrawFeedback(actor, { feedbackId: withdrawn.id }, { expectedVersion: withdrawn.version }));

  // Reported by its recipient (it mentions their time records): waiting in the moderation queue.
  const reported = sent.get('approver-to-employee-reported');
  if (reported) {
    await as('employee', -6, actor => reportFeedback(actor, {
      feedbackId: reported.id,
      reason: 'personal_data',
      note: 'Prefiro tratar o meu ponto diretamente com o RH.',
    }));
  }

  // The employee persona asks three colleagues: one answers, one declines, one lets it expire.
  const own = await as('employee', -40, actor => requestFeedback(actor, {
    inviteePersonIds: [personOf('production-coordinator'), personOf('hr-analyst'), personOf('shift-leader-day')],
    prompt: 'Como foi a minha participação na implantação do novo quadro de segurança da linha?',
    dueOn: story.date({ days: -26 }),
    newId: story.id('performance:feedback-request:employee'),
  }));
  const invitationOf = async (persona: PersonaCode, day: number) => as(persona, day, async actor => (await myRequests(actor, {})).invited.find(entry => entry.requestId === own?.id)?.id ?? null);
  if (own) {
    const managerInvitation = await invitationOf('manager', -35);
    if (managerInvitation) {
      await as('manager', -35, actor => sendFeedback(actor, {
        invitationId: managerInvitation,
        framework: 'sbi',
        body: {
          situation: 'Na montagem do quadro de segurança da linha 2.',
          behaviour: 'Você ouviu o turno da noite antes de definir os itens.',
          impact: 'O quadro já saiu com o que as duas equipes usam.',
        },
        newId: story.id('performance:feedback:answer-manager'),
      }));
    }
    const hrInvitation = await invitationOf('hr_generalist', -33);
    if (hrInvitation) {
      await as('hr_generalist', -33, actor => declineRequest(actor, {
        invitationId: hrInvitation,
        reason: 'Não acompanhei a implantação de perto; a Raimunda pode falar melhor.',
      }));
    }
  }

  // The manager persona asks about a report she manages; the request is still open.
  await as('administrator', -4, async (actor) => {
    const report = await feedbackRecipient(actor, { personId: personOf('hr-analyst') });
    if (!report.relationships.some(entry => entry.manager?.personId === story.persona('administrator').personId)) return;
    await requestFeedback(actor, {
      subjectPersonId: personOf('hr-analyst'), inviteePersonIds: [personOf('people-payroll-coordinator')],
      prompt: 'Que ajustes você sugere para a próxima oficina de integração?', dueOn: story.date({ days: 9 }),
      newId: story.id('performance:feedback-request:hr-analyst'),
    });
  });
  const managerPerson = story.persona('manager').personId;
  await as('manager', -5, async (actor) => {
    const report = await feedbackRecipient(actor, { personId: personOf('operator-3') });
    if (!report.relationships.some(entry => entry.manager?.personId === managerPerson)) return;
    await requestFeedback(actor, {
      subjectPersonId: personOf('operator-3'),
      inviteePersonIds: [personOf('shift-leader-day'), personOf('quality-analyst')],
      prompt: 'Como o Antônio tem conduzido as verificações de qualidade no turno da noite?',
      newId: story.id('performance:feedback-request:operator-3'),
    });
  });
}

export const demo: Omit<DemoSeed, 'dependsOn'> = { seed };
