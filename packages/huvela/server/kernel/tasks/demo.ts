/**
 * The `tasks` kernel module's facts in the shared demo story, through its own entry point:
 *
 * - an onboarding template (`people.onboarding`): the contract sent by HR, the equipment booked by
 *   the line manager, the system accesses opened by the administrators after the equipment, and the
 *   welcome on the first day after the contract;
 * - a Checklist of it for the developer who starts in three weeks, half done: the manager booked
 *   the equipment and the administrator persona opened the accesses; the contract, which HR should
 *   have sent four days ago, is overdue for the HR generalist persona; the welcome waits for it.
 *
 * Where the people port does not answer from the cast (a test's empty port), nobody owns the Tasks
 * and they are left open. Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed, DemoStory } from '../../demo';
import { HuvelaError } from '../errors';
import type { CommandContext } from '../http';
import { type ChecklistStatus, completeAs, instantiateChecklist } from './checklists';
import type { Evidence, TaskTemplateDefinition } from './domain/checklist';
import { taskListKind } from './kinds';
import { publishTemplateVersion } from './templates';

const before = (amount: number) => ({ kind: 'relative', amount, unit: 'calendar_days', direction: 'before' }) as const;

const ONBOARDING: TaskTemplateDefinition = {
  items: [
    {
      key: 'contract',
      title: 'Enviar o contrato de trabalho para assinatura',
      description: 'Conferir os dados da admissão e enviar o contrato pelo portal de assinaturas.',
      owner: { kind: 'profile_holders', profile: 'hr_generalist' },
      due: before(25),
      evidence: { kind: 'confirmation' },
    },
    {
      key: 'equipment',
      title: 'Reservar notebook e crachá',
      owner: { kind: 'line_manager', level: 1 },
      due: before(10),
      evidence: { kind: 'confirmation' },
    },
    {
      key: 'access',
      title: 'Criar os acessos aos sistemas',
      description: 'E-mail, rede e as ferramentas da equipe.',
      owner: { kind: 'profile_holders', profile: 'administrator' },
      due: before(3),
      evidence: { kind: 'none' },
      dependsOn: ['equipment'],
    },
    {
      key: 'welcome',
      title: 'Receber no primeiro dia e apresentar a equipe',
      owner: { kind: 'line_manager', level: 1 },
      due: { kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after' },
      evidence: { kind: 'confirmation' },
      dependsOn: ['contract'],
    },
  ],
  fallback: { kind: 'profile_holders', profile: 'administrator' },
};

/**
 * Completes a Task as the first of its owners (the line manager, or the persona holding the profile).
 * Where nobody owns it (a test's empty port), it is left open.
 */
async function completeFor(ctx: CommandContext, started: ChecklistStatus, key: string, evidence: Evidence | null): Promise<void> {
  const owner = started.tasks.find(entry => entry.key === key)?.owners[0];
  if (!owner) return;
  try {
    await completeAs(ctx, { taskId: started.tasks.find(entry => entry.key === key)!.taskId, evidence }, owner);
  }
  catch (error) {
    if (!HuvelaError.is(error, 'no_access')) throw error;
  }
}

async function onboarding(ctx: CommandContext, story: DemoStory): Promise<void> {
  const version = await publishTemplateVersion(ctx, {
    id: story.id('tasks:template:onboarding'),
    key: 'people.onboarding',
    name: 'Integração de novos colaboradores',
    definition: ONBOARDING,
    note: 'Modelo inicial; o editor de modelos chega com a sessão de integração.',
  });
  const newcomer = story.relationship(story.cases.preHire);
  // The onboarding area does not exist yet, so the Checklist is its own record. Where the people port
  // does not know the newcomer (a test's empty port), nothing is started.
  const listId = story.id('tasks:list:onboarding-pre-hire');
  let started: ChecklistStatus;
  try {
    started = await instantiateChecklist(ctx, {
      id: listId,
      templateVersionId: version.id,
      anchor: newcomer.start,
      subject: { kind: taskListKind, id: listId, relationshipId: newcomer.id },
      participants: { newcomer: [{ personId: newcomer.personId, userId: null }] },
    });
  }
  catch (error) {
    if (HuvelaError.is(error, 'invalid_input')) return;
    throw error;
  }
  await completeFor(ctx, started, 'equipment', { kind: 'confirmation', confirmed: true, note: 'Notebook e crachá reservados com o suporte.' });
  await completeFor(ctx, started, 'access', null);
}

export const demo: DemoSeed = {
  dependsOn: ['structure', 'access'],
  async seed(ctx, story) {
    await onboarding(ctx, story);
  },
};
