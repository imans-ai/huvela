/**
 * Operation group `development`'s part of the `performance` area's demo, written through the entry
 * point by the personas who take part, each step on its own day before the anchor:
 *
 * - The employee persona's own plan, active at once: a text objective and three actions of
 *   different kinds, one done, one in progress and one owned by the manager and overdue.
 * - The payroll analyst's plan, proposed from her released review: the objectives the review's
 *   competency gaps propose, confirmed by her, with a text objective and a project.
 * - A plant operator without a user account: a plan the manager persona drafted from the
 *   operator's released review and activated ("not seen by" the operator).
 *
 * Text a person would type is in Brazilian Portuguese.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DemoSeed, type DemoStory, type PersonaCode, asPersona, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { cycleReviews } from '../cycles/cycles';
import { DEMO_KEYS as CYCLE_KEYS } from '../cycles/demo';
import { PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW } from '../templates/common';
import { recordActionProgress, saveAction, saveObjective } from './items';
import { activatePlan, draftPlan } from './plans';
import { type Proposal, proposeFromResult } from './proposals';

type Step<T> = (as: CommandContext) => Promise<T>;

const PERMISSIONS: readonly PermissionCode[] = [PERFORMANCE_PARTICIPATE, 'huvela.competencies.view'];

/** The objectives a proposal offers, as `draftPlan` confirms them. */
const confirmed = (proposal: Proposal | null) => (proposal?.objectives ?? []).map(item => ({
  kind: item.kind,
  competencyId: item.competencyId,
  targetLevel: item.targetLevel,
  sourceResultVersionId: item.sourceResultVersionId,
}));

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const as = <T>(persona: PersonaCode, day: number, step: Step<T>) => at(ctx, story.date({ days: day }), past =>
    asPersona(past, { story, persona, permissions: PERMISSIONS }, step));
  const reviews = await asPersona(ctx, { story, persona: 'administrator', permissions: [PERFORMANCE_VIEW] }, actor => cycleReviews(actor, { cycleId: story.id(CYCLE_KEYS.annual) })) ?? [];
  const reviewOf = (key: string): Id | null => reviews.find(entry => entry.relationshipId === story.relationship(`relationship:${key}`).id)?.id ?? null;

  // The employee persona's own plan.
  await as('employee', -20, async (actor) => {
    const plan = await draftPlan(actor, { title: 'Tornar-me operadora de empilhadeira', targetOn: story.date({ months: 4 }) });
    const objective = await saveObjective(actor, { planId: plan.id, kind: 'text', text: 'Operar a empilhadeira com segurança no turno do dia' });
    const course = await saveAction(actor, {
      planId: plan.id,
      kind: 'course',
      title: 'Curso de operador de empilhadeira',
      objectiveId: objective.id,
      tag: 'formal',
      dueOn: story.date({ days: 10 }),
      link: 'https://formare.example/cursos/empilhadeira',
    });
    await recordActionProgress(actor, { actionId: course.id, state: 'in_progress', note: 'Inscrita na turma de março.' }, { expectedVersion: course.version });
    await saveAction(actor, {
      planId: plan.id,
      kind: 'practice',
      title: 'Acompanhar o operador do turno da noite em duas cargas',
      objectiveId: objective.id,
      tag: 'experience',
      ownerKind: 'manager',
      dueOn: story.date({ days: -3 }),
    });
    const reading = await saveAction(actor, { planId: plan.id, kind: 'reading', title: 'Ler o procedimento de movimentação de cargas', tag: 'formal', dueOn: story.date({ days: -10 }) });
    await recordActionProgress(actor, { actionId: reading.id, state: 'done' }, { expectedVersion: reading.version });
  });

  // The payroll analyst's plan, proposed from her released review.
  const analystReview = reviewOf('payroll-analyst');
  if (analystReview) {
    await as('payroll_analyst', -3, async (actor) => {
      const proposal = await proposeFromResult(actor, { reviewId: analystReview });
      const plan = await draftPlan(actor, { title: 'Próximo ciclo: eSocial e comunicação', targetOn: story.date({ months: 6 }), objectives: confirmed(proposal) });
      const objective = await saveObjective(actor, { planId: plan.id, kind: 'text', text: 'Conduzir sozinha o envio dos eventos periódicos do eSocial' });
      await saveAction(actor, { planId: plan.id, kind: 'project', title: 'Documentar o passo a passo do fechamento do eSocial', objectiveId: objective.id, tag: 'experience', dueOn: story.date({ days: 45 }) });
      await saveAction(actor, { planId: plan.id, kind: 'mentoring', title: 'Conversas quinzenais com a analista de RH', tag: 'social', dueOn: story.date({ days: 60 }) });
    });
  }

  // A plant operator without a user account: drafted by the manager persona and activated.
  const operatorReview = reviewOf('operator-3');
  if (operatorReview) {
    await as('manager', -2, async (actor) => {
      const proposal = await proposeFromResult(actor, { reviewId: operatorReview });
      const plan = await draftPlan(actor, {
        personId: proposal.personId,
        title: 'Organização do posto e segurança',
        objectives: [...confirmed(proposal), { kind: 'text', text: 'Manter o posto organizado pelo padrão 5S' }],
      });
      await saveAction(actor, { planId: plan.id, kind: 'practice', title: 'Praticar a conferência de segurança com o líder de turno', tag: 'experience', ownerKind: 'manager', dueOn: story.date({ days: 30 }) });
      await activatePlan(actor, { planId: plan.id }, { expectedVersion: plan.version });
    });
  }
}

export const demo: Omit<DemoSeed, 'dependsOn'> = { seed };
