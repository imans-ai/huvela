/**
 * Operation group `reviews`'s part of the `performance` area's demo: the first cycle's reviews
 * moved through their stages by the personas who take part in them, through the entry point, each
 * step on its own day before the anchor.
 *
 * - The People unit, conducted by the administrator persona: the HR generalist's review released
 *   with a Decided Rating above the suggestion and its justification, its acknowledgement pending;
 *   the payroll analyst's self form returned by HR with a reason and sent again, an item answered
 *   "not applicable", released and acknowledged with a reply; the payroll approver's self form
 *   still to write.
 * - Production, conducted by the manager persona (plant workers without a user account: `self`
 *   not available, acknowledgement unavailable): two reviews released, two ready to release, two
 *   waiting for the Conclusion, the rest still collecting; the employee persona's self form saved as
 *   a draft and not sent.
 * - Maintenance and Quality, whose managers have no user account, stay collecting.
 *
 * Ratings are spread over the scale's upper three labels and never low for a persona; the text a
 * manager or a worker would type is in Brazilian Portuguese.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DemoSeed, type DemoStory, type PersonaCode, asPersona, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { AnswerValue } from '../../../kernel/questionnaire';
import { seedOperationsCalibration } from '../calibration/demo';
import { cycleReviews, launchCycle, previewPopulation, saveCycleDraft } from '../cycles/cycles';
import { DEMO_KEYS as CYCLE_KEYS } from '../cycles/demo';
import { PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW } from '../templates/common';
import { DEMO_KEYS as TEMPLATE_KEYS } from '../templates/demo';
import { publishTemplate, saveTemplateDraft, template } from '../templates/templates';
import type { FormView } from '../templates/domain/definition';
import { withDemoGoalsSource } from '../templates/goals-source';
import { type SubmitConclusionInput, submitConclusion } from './conclusion';
import { amendResult, contestResult, decideContest } from './contest';
import { form, returnSubmission, saveAnswers, submitForm } from './forms';
import { type ReviewView, myWork, review } from './reads';
import { acknowledgeResult, openCalibrationChange, releaseReview } from './release';
import { acknowledgeNotice, confirmRaters, proposeRaters } from './raters';
import { CONTEST_DECIDE, RESULTS_AMEND } from './results';

type Step = (as: CommandContext) => Promise<unknown>;

/** How a rater answers: the point aimed at on every scale, and items left "not applicable". */
interface Answering {
  readonly level: number;
  readonly developmentGap?: string;
  readonly notApplicable?: readonly string[];
  readonly highlights?: string;
}

const HIGHLIGHTS = 'Organizou a troca de turno e treinou dois colegas novos.';
const LOW_POINT_COMMENT = 'Combinamos acompanhar isso juntos no próximo trimestre.';

/** The answers a rater gives to every item of their form. */
function answersOf(view: FormView, answering: Answering): Record<string, AnswerValue> {
  const answers: Record<string, AnswerValue> = {};
  for (const section of view.sections) {
    for (const item of section.items) {
      if (item.kind === 'comment') {
        if (item.id.endsWith('__highlights')) answers[item.id] = answering.highlights ?? HIGHLIGHTS;
        continue;
      }
      if (item.allowNotApplicable && answering.notApplicable?.some(suffix => item.id.endsWith(suffix))) {
        answers[item.id] = 'not_applicable';
        continue;
      }
      const level = item.competency && item.competency.code === answering.developmentGap
        ? item.competency.expectedLevel - 1
        : answering.level;
      const point = item.points[Math.min(item.points.length, Math.max(1, level)) - 1];
      if (!point) continue;
      answers[item.id] = point.value;
      if (item.comment && point.value <= item.comment.atOrBelow) answers[item.comment.itemId] = LOW_POINT_COMMENT;
    }
  }
  return answers;
}

/** The Conclusion: the suggestion as the Decided Rating, unless the manager decided otherwise with a justification. */
function conclusionOf(view: ReviewView, summary: string, decided?: { code: string; justification: string }): SubmitConclusionInput {
  if (view.template.developmentOnly) return { reviewId: view.id, summary };
  const potential = view.potential ? { rating: 'broaden', answers: { agility: 2, scope: 2, drive: 2 }, justification: 'Aprendeu um processo novo e o aplicou com autonomia.' } : undefined;
  return { reviewId: view.id, summary, decidedRating: decided?.code ?? view.computed?.suggested?.code ?? null, justification: decided?.justification, potential };
}

const PERMISSIONS: Readonly<Partial<Record<PersonaCode, readonly PermissionCode[]>>> = {
  hr_generalist: [PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, PERFORMANCE_MANAGE, CONTEST_DECIDE],
};

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  // The cycle's reviews as the administrator persona reads them (a Grant over every Legal Entity),
  // since the seed's own actor may hold no Grant.
  const reviews = await asPersona(ctx, { story, persona: 'administrator', permissions: [PERFORMANCE_VIEW] }, as => cycleReviews(as, { cycleId: story.id(CYCLE_KEYS.annual) })) ?? [];
  const reviewOf = (key: string): Id | null => reviews.find(entry => entry.relationshipId === story.relationship(`relationship:${key}`).id)?.id ?? null;

  /** Runs one step as a persona on a day before the anchor; nothing where the persona acts nowhere. */
  const as = (persona: PersonaCode, day: number, step: Step) => at(ctx, story.date({ days: day }), past =>
    asPersona(past, { story, persona, permissions: PERMISSIONS[persona] ?? [PERFORMANCE_PARTICIPATE] }, step));

  /** The persona's open form on a review, answered and sent (or only saved as a draft). */
  const answer = (persona: PersonaCode, day: number, key: string, answering: Answering, options: { send?: boolean } = {}) => as(persona, day, async (actor) => {
    const reviewId = reviewOf(key);
    const item = (await myWork(actor, {})).find(entry => entry.kind === 'form' && entry.reviewId === reviewId);
    if (!item?.raterId) return;
    const opened = await form(actor, { raterId: item.raterId });
    const answers = answersOf(opened.form, answering);
    if (options.send === false) await saveAnswers(actor, { raterId: item.raterId, answers, expectedVersion: opened.draft?.version ?? 0 });
    else await submitForm(actor, { raterId: item.raterId, answers });
  });

  const conclude = (persona: PersonaCode, day: number, key: string, summary: string, decided?: { code: string; justification: string }) => as(persona, day, async (actor) => {
    const reviewId = reviewOf(key);
    if (!reviewId) return;
    const view = await review(actor, { reviewId });
    await submitConclusion(actor, conclusionOf(view, summary, decided), { expectedVersion: view.version });
  });

  const release = (persona: PersonaCode, day: number, key: string) => as(persona, day, async (actor) => {
    const reviewId = reviewOf(key);
    if (!reviewId) return;
    const view = await review(actor, { reviewId });
    if (view.calibration?.needsOpening) await openCalibrationChange(actor, { reviewId }, { expectedVersion: view.version });
    await releaseReview(actor, { reviewId, conversationHeldOn: story.date({ days: day }) }, { expectedVersion: view.version });
  });

  // The People unit: the administrator persona conducts.
  await answer('hr_generalist', -16, 'hr-analyst', { level: 4, highlights: 'Conduzi a revisão dos perfis de acesso e o treinamento de novos gestores.' });
  await answer('payroll_analyst', -15, 'payroll-analyst', { level: 4, notApplicable: ['__safety'], highlights: 'Fechei a folha de dezembro sem retrabalho.' });
  await as('hr_generalist', -13, async (actor) => {
    const reviewId = reviewOf('payroll-analyst');
    if (!reviewId) return;
    const view = await review(actor, { reviewId });
    const self = view.raters?.find(entry => entry.relation === 'self');
    if (!self) return;
    await returnSubmission(actor, { raterId: self.id, reason: 'Pode incluir um exemplo concreto em "O que marcou o período?"' }, { expectedVersion: self.version });
  });
  await answer('payroll_analyst', -11, 'payroll-analyst', { level: 4, notApplicable: ['__safety'], highlights: 'Fechei a folha de dezembro sem retrabalho e documentei o passo a passo do 13º.' });
  await answer('administrator', -10, 'hr-analyst', { level: 4, highlights: 'Assumiu a revisão de acessos e entregou antes do prazo.' });
  await answer('administrator', -10, 'payroll-analyst', { level: 4, notApplicable: ['__safety'] });
  await conclude('administrator', -9, 'hr-analyst', 'Ano consistente, com destaque para a revisão de acessos.', {
    code: 'outstanding',
    justification: 'Liderou sozinho a revisão dos perfis de acesso de todas as unidades, fora do escopo combinado.',
  });
  await conclude('administrator', -9, 'payroll-analyst', 'Entregas no prazo e documentação que ajudou o time inteiro.');
  await release('administrator', -6, 'hr-analyst');
  await release('administrator', -5, 'payroll-analyst');
  await as('payroll_analyst', -4, async (actor) => {
    const reviewId = reviewOf('payroll-analyst');
    if (!reviewId) return;
    const view = await review(actor, { reviewId });
    const acceptance = view.acknowledgement?.acceptance;
    if (!acceptance) return;
    await acknowledgeResult(actor, { reviewId, contentHash: acceptance.contentHash, confirmed: true, reply: 'Obrigada pela conversa. Quero focar no eSocial no próximo ciclo.' });
  });

  // Production: the manager persona conducts; the employee persona keeps a draft.
  const production = [
    { key: 'shift-leader-day', level: 5, summary: 'Referência para o turno do dia; conduz as trocas de turno com cuidado.', released: true },
    { key: 'operator-3', level: 4, developmentGap: 'OPERACAO-SEGURA', summary: 'Experiência que o turno da noite valoriza; vamos praticar a conferência de segurança antes da operação.', released: true },
    { key: 'shift-leader-night', level: 4, summary: 'Turno da noite estável e sem acidentes no ano.', released: false },
    { key: 'operator-2', level: 3, summary: 'Entregou a produção combinada; vamos trabalhar a organização do posto.', released: false },
  ];
  for (const entry of production) await answer('manager', -12, entry.key, entry);
  await answer('manager', -8, 'operator-5', { level: 4 });
  await answer('manager', -8, 'operator-night', { level: 3 });
  for (const entry of production) await conclude('manager', -7, entry.key, entry.summary);
  await seedOperationsCalibration(ctx, story, production.flatMap((entry) => {
    const id = reviewOf(entry.key);
    return id ? [id] : [];
  }));
  for (const entry of production.filter(item => item.released)) await release('manager', -3, entry.key);
  const payrollReview = reviewOf('payroll-analyst');
  if (payrollReview) {
    const opened = await as('payroll_analyst', -3, actor => contestResult(actor, { reviewId: payrollReview, ground: 'missing_evidence', text: 'A documentação do fechamento do décimo terceiro não constou do resumo.' }));
    if (opened) await as('hr_generalist', -2, actor => decideContest(actor, {
      caseId: (opened as Awaited<ReturnType<typeof contestResult>>).caseId,
      reasoning: 'A documentação foi conferida e deve constar da conclusão.',
      changes: { summary: 'Entregas no prazo e roteiro do décimo terceiro documentado e compartilhado com a equipe.' },
    }));
  }
  const amendedReview = reviewOf('operator-3');
  if (amendedReview) await at(ctx, story.date({ days: -1 }), past => asPersona(past, { story, persona: 'administrator', permissions: [RESULTS_AMEND] }, actor => amendResult(actor, {
    reviewId: amendedReview, reason: 'data_error', changes: { summary: 'O turno da noite já pratica a conferência de segurança antes da operação; o próximo passo é documentá-la.' },
  })));
  await answer('employee', -2, 'operator', { level: 4, highlights: 'Ajudei a montar o novo quadro de segurança da linha.' }, { send: false });
  await seedPooledReview(ctx, story);
  await seedGoalReview(ctx, story);
}

async function seedGoalReview(ctx: CommandContext, story: DemoStory): Promise<void> {
  const cycleId = story.id('performance:cycle:goals-review');
  const employee = story.persona('employee');
  const launch = story.date({ days: -2 });
  await withDemoGoalsSource({
    async assessmentSnapshot(_actor, { relationshipId }) {
      return relationshipId === employee.relationshipId
        ? {
            goals: [
              { ref: story.id('performance:demo:goal:checklist'), title: 'Revisar a lista de conferência do turno', attainment: 0.8, weight: null, final: false },
              { ref: story.id('performance:demo:goal:training'), title: 'Acompanhar o treinamento da equipe', attainment: null, weight: null, final: false },
            ],
            context: [{ ref: story.id('performance:demo:goal:production'), title: 'Reduzir paradas na linha de produção' }],
          }
        : { goals: [], context: [] };
    },
  }, () => at(ctx, launch, past => asPersona(past, { story, persona: 'administrator', permissions: [PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_VIEW] }, async (admin) => {
    const annual = (await template(admin, { templateId: story.id(TEMPLATE_KEYS.annual) })).current;
    if (!annual) return;
    const name = { 'pt-br': 'Avaliação de metas', 'en': 'Goals review', 'es': 'Evaluación de metas' };
    const draft = await saveTemplateDraft(admin, {
      id: story.id('performance:template:goals-review'), code: 'goals_review', name,
      definition: { ...annual.definition, sections: [...annual.definition.sections, { id: 'goals', instrument: 'goals', title: name, scoring: 'attainment', weight: 1 }] },
    });
    const published = await publishTemplate(admin, { templateId: draft.id }, { expectedVersion: draft.version });
    const rule = { predicates: [{ kind: 'job', values: [story.id('performance:demo:no-job')] }], include: [employee.relationshipId] };
    const cycle = await saveCycleDraft(admin, {
      id: cycleId, name: name['pt-br'], templateVersionId: published.current!.id, rule, referenceDate: launch,
      period: { from: story.date({ years: -1 }), to: story.date({ days: -3 }) },
      schedule: { answeringDue: story.date({ days: 10 }), conclusionDue: story.date({ days: 15 }), releaseFrom: story.date({ days: 16 }), releaseUntil: story.date({ days: 30 }) },
    });
    const preview = await previewPopulation(admin, { rule, referenceDate: launch });
    await launchCycle(admin, { cycleId, previewHash: preview.hash }, { expectedVersion: cycle.version });
  })));
}

async function seedPooledReview(ctx: CommandContext, story: DemoStory): Promise<void> {
  const permissions = [PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_VIEW, PERFORMANCE_PARTICIPATE];
  const launch = story.date({ days: -9 });
  const subject = story.persona('manager');
  const cycleId = story.id('performance:cycle:leadership-360');
  const reviewId = await at(ctx, launch, past => asPersona(past, { story, persona: 'administrator', permissions }, async (admin) => {
    const version = (await template(admin, { templateId: story.id(TEMPLATE_KEYS.leadership) })).current;
    if (!version) return null;
    const rule = { predicates: [{ kind: 'job', values: [story.id('performance:demo:no-job')] }], include: [subject.relationshipId] };
    const draft = await saveCycleDraft(admin, {
      id: cycleId, name: 'Liderança 360', templateVersionId: version.id, rule, referenceDate: launch,
      period: { from: story.date({ years: -1 }), to: story.date({ days: -10 }) },
      schedule: { answeringDue: story.date({ days: 2 }), conclusionDue: story.date({ days: 10 }), releaseFrom: story.date({ days: 11 }), releaseUntil: story.date({ days: 30 }) },
    });
    const preview = await previewPopulation(admin, { rule, referenceDate: launch });
    await launchCycle(admin, { cycleId, previewHash: preview.hash }, { expectedVersion: draft.version });
    return (await cycleReviews(admin, { cycleId }))[0]?.id ?? null;
  }));
  if (!reviewId) return;
  const peers = ['hr_generalist', 'payroll_analyst'] as const;
  await at(ctx, story.date({ days: -8 }), past => asPersona(past, { story, persona: 'manager', permissions }, async (actor) => {
    const view = await review(actor, { reviewId });
    await proposeRaters(actor, { reviewId, nominees: peers.map(persona => ({ personId: story.persona(persona).personId, relation: 'peer', acceptWarnings: true })) }, { expectedVersion: view.version });
  }));
  await at(ctx, story.date({ days: -7 }), past => asPersona(past, { story, persona: 'administrator', permissions }, async (admin) => {
    const view = await review(admin, { reviewId });
    await confirmRaters(admin, { reviewId }, { expectedVersion: view.version });
  }));
  for (const persona of ['manager', 'employee', ...peers] as const) {
    await at(ctx, story.date({ days: -5 }), past => asPersona(past, { story, persona, permissions }, async (actor) => {
      const item = (await myWork(actor, {})).find(entry => entry.reviewId === reviewId && entry.raterId);
      if (!item?.raterId) return;
      const { raterId } = item;
      const notice = await form(actor, { raterId });
      if (notice.notice) await acknowledgeNotice(actor, { raterId });
      const screen = await form(actor, { raterId });
      await submitForm(actor, { raterId, answers: answersOf(screen.form, { level: 4, highlights: 'Compartilha prioridades da semana e abre espaço para perguntas.' }) });
    }));
  }
}

export const demo: Omit<DemoSeed, 'dependsOn'> = { seed };
