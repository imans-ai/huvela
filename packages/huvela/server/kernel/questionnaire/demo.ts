/**
 * The questionnaire engine's facts in the shared demo story, added through its entry point:
 *
 * - an identified onboarding check-in, with an open admission for the employee persona, that shows
 *   the newer item types: headings, a date, a number, yes/no with a Person question shown only
 *   after "yes", "not applicable" on a scale, and a comment required for a low answer;
 * - an anonymous climate pulse under the `survey` protocol, answered by the story's current
 *   employees, broken down by establishment and closed: its one Release shows the total, shown
 *   establishments, establishments too small to show, bands for the smaller shown ones, a Theme
 *   score and the comments kept above the comment minimum;
 * - a second, open survey with an admission for the employee persona, so the answering page shows
 *   the survey's promise.
 *
 * Until Host Users are linked to Persons (the access module), the demo admits the cast for the
 * Host User who loaded the story: that is who can open the persona's admissions in For me, and it
 * lets this seed answer the closed pulse through the same entry point a Respondent uses. Without a
 * signed-in user the pulse keeps its admissions and gets no answers.
 */
import type { DemoSeed, DemoStory } from '../../demo';
import type { CommandContext } from '../http';
import type { AnswerValue } from './domain/definition';
import type { ReleasePlanInput } from './domain/plan';
import { admitRespondent, closeCollection, openCollection } from './collections';
import { submitAnswers } from './answering';
import { publishQuestionnaire } from './versions';

const text = (ptBr: string, en: string, es: string) => ({ 'pt-br': ptBr, en, es });
const agreement = {
  minLabel: text('Discordo totalmente', 'Strongly disagree', 'Totalmente en desacuerdo'),
  maxLabel: text('Concordo totalmente', 'Strongly agree', 'Totalmente de acuerdo'),
};

const onboarding = {
  key: 'questionnaire.onboarding_check_in',
  title: text('Check-in de integração', 'Onboarding check-in', 'Seguimiento de incorporación'),
  description: text(
    'Conte como foram suas primeiras semanas. Suas respostas são vistas pela equipe de Pessoas, com o seu nome.',
    'Tell us how your first weeks went. The People team sees your answers, with your name.',
    'Cuéntenos cómo fueron sus primeras semanas. El equipo de Personas ve sus respuestas, con su nombre.',
  ),
  items: [
    { id: 'first_weeks', type: 'heading', text: text('Suas primeiras semanas', 'Your first weeks', 'Sus primeras semanas') },
    { id: 'first_day', type: 'date', required: false, text: text('Em que dia você começou?', 'Which day did you start?', '¿Qué día empezó?') },
    {
      id: 'role_clarity', type: 'scale', text: text('Sei o que se espera de mim', 'I know what is expected of me', 'Sé lo que se espera de mí'), scale: { min: 1, max: 5, ...agreement },
      commentAtOrBelow: { point: 2, item: 'comment' },
    },
    {
      id: 'training', type: 'scale', allowNotApplicable: true, scale: { min: 1, max: 5, ...agreement },
      text: text('O treinamento inicial foi útil', 'The initial training was useful', 'La formación inicial fue útil'),
      help: text('Escolha "Não se aplica" se você ainda não teve treinamento.', 'Choose "Not applicable" if you have not had any training yet.', 'Elija "No aplica" si todavía no tuvo formación.'),
    },
    {
      id: 'training_hours', type: 'number', required: false, min: 0, max: 200, decimals: 1,
      text: text('Quantas horas de treinamento você teve?', 'How many hours of training did you have?', '¿Cuántas horas de formación tuvo?'),
    },
    { id: 'people_and_tools', type: 'heading', text: text('Pessoas e ferramentas', 'People and tools', 'Personas y herramientas') },
    { id: 'has_buddy', type: 'yes_no', text: text('Você tem um padrinho ou madrinha?', 'Do you have a buddy?', '¿Tiene un padrino o madrina?') },
    {
      id: 'buddy', type: 'person', showIf: { item: 'has_buddy', anyOf: ['yes'] },
      text: text('Quem é seu padrinho ou madrinha?', 'Who is your buddy?', '¿Quién es su padrino o madrina?'),
    },
    {
      id: 'equipment', type: 'single_choice', text: text('Recebi o que preciso para trabalhar', 'I received what I need to work', 'Recibí lo que necesito para trabajar'),
      options: [
        { id: 'all', text: text('Tudo', 'Everything', 'Todo') },
        { id: 'partly', text: text('Em parte', 'Partly', 'En parte') },
        { id: 'nothing', text: text('Nada ainda', 'Nothing yet', 'Nada todavía') },
      ],
    },
    {
      id: 'support', type: 'multi_choice', required: false, text: text('Quem mais ajudou?', 'Who helped most?', '¿Quién ayudó más?'),
      options: [
        { id: 'manager', text: text('Minha liderança', 'My manager', 'Mi responsable') },
        { id: 'buddy', text: text('Meu padrinho ou madrinha', 'My buddy', 'Mi padrino o madrina') },
        { id: 'people_team', text: text('Equipe de Pessoas', 'People team', 'Equipo de Personas') },
      ],
    },
    { id: 'comment', type: 'text', required: false, maxLength: 1000, text: text('Algo mais?', 'Anything else?', '¿Algo más?') },
  ],
};

const climate = {
  key: 'questionnaire.climate_pulse',
  title: text('Pesquisa de clima', 'Climate pulse', 'Encuesta de clima'),
  description: text(
    'Anônima: suas respostas são guardadas sem nenhum vínculo com você. Registramos apenas que você respondeu.',
    'Anonymous: your answers are stored with no link to you. We only record that you answered.',
    'Anónima: sus respuestas se guardan sin ningún vínculo con usted. Solo registramos que respondió.',
  ),
  items: [
    { id: 'workload', type: 'scale', text: text('Minha carga de trabalho é razoável', 'My workload is manageable', 'Mi carga de trabajo es razonable'), scale: { min: 1, max: 5, ...agreement } },
    { id: 'recognition', type: 'scale', text: text('Sinto que meu trabalho é reconhecido', 'I feel my work is recognised', 'Siento que mi trabajo es reconocido'), scale: { min: 1, max: 5, ...agreement } },
    { id: 'recommend', type: 'nps', text: text('Você recomendaria a empresa a um amigo?', 'Would you recommend the company to a friend?', '¿Recomendaría la empresa a un amigo?') },
    { id: 'comment', type: 'text', required: false, maxLength: 1000, text: text('O que melhoraria seu dia a dia?', 'What would improve your day-to-day?', '¿Qué mejoraría su día a día?') },
  ],
};

const COMMENTS = ['Mais pausas no turno da noite', 'Ferramentas melhores na linha 2', 'Mais treinamento', 'Ônibus fretado mais cedo', 'Feedback mais frequente'];

/** The answers of the n-th Respondent of the closed pulse: varied, deterministic. */
function pulseAnswers(n: number): Record<string, AnswerValue> {
  return {
    workload: 1 + ((n * 3) % 5),
    recognition: 1 + ((n * 2 + 1) % 5),
    recommend: (n * 7) % 11,
    comment: n % 4 === 0 ? COMMENTS[(n / 4) % COMMENTS.length]! : null,
  };
}

const AGREEMENT_BANDS = { 1: 'unfavourable', 2: 'unfavourable', 3: 'neutral', 4: 'favourable', 5: 'favourable' };

/** The pulse's Release Plan: by establishment, with favourability bands and one Theme. */
function pulsePlan(expectedGroups: ReleasePlanInput['expectedGroups']): ReleasePlanInput {
  return {
    views: [{ key: 'by_establishment', groupBy: ['establishment'] }],
    bands: { workload: AGREEMENT_BANDS, recognition: AGREEMENT_BANDS },
    composites: [{ key: 'wellbeing', items: ['workload', 'recognition'], band: 'favourable' }],
    ...(expectedGroups ? { expectedGroups } : {}),
  };
}

function viewerUserId(ctx: CommandContext): string | null {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null;
}

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const userId = viewerUserId(ctx);
  const employee = story.persona('employee');

  const checkIn = await publishQuestionnaire(ctx, { definition: onboarding });
  const intake = await openCollection(ctx, { versionId: checkIn.versionId, identityMode: 'identified', dataClass: 'employment' });
  await admitRespondent(ctx, { collectionId: intake.id, respondent: { personId: employee.personId, userId } });

  const pulse = await publishQuestionnaire(ctx, { definition: climate });
  const current = story.relationships.filter(relationship => relationship.kind === 'employee' && relationship.end === null);
  const admitted = new Map<string, number>();
  for (const relationship of current) admitted.set(relationship.establishmentId, (admitted.get(relationship.establishmentId) ?? 0) + 1);
  const expectedGroups = [...admitted].map(([establishment, count]) => ({ group: { establishment }, admitted: count }));
  const closed = await openCollection(ctx, {
    versionId: pulse.versionId,
    identityMode: 'anonymous',
    protocol: 'survey',
    dataClass: 'employment',
    dimensions: ['establishment'],
    release: pulsePlan(expectedGroups),
  });
  // Not everyone answers: every tenth person, and one person at the smallest establishment, which
  // then has fewer answers than the minimum and is hidden, with a sibling hidden beside it.
  const smallest = [...admitted].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
  const silent = current.find(relationship => relationship.establishmentId === smallest)?.key;
  let n = 0;
  for (const relationship of current) {
    const admission = await admitRespondent(ctx, {
      collectionId: closed.id,
      respondent: { personId: relationship.personId, userId },
      group: { establishment: relationship.establishmentId },
    });
    n += 1;
    if (userId !== null && n % 10 !== 0 && relationship.key !== silent) await submitAnswers(ctx, { admissionId: admission.id, answers: pulseAnswers(n) });
  }
  await closeCollection(ctx, { collectionId: closed.id });

  const weekly = await openCollection(ctx, {
    versionId: pulse.versionId,
    identityMode: 'anonymous',
    protocol: 'survey',
    dataClass: 'employment',
    dimensions: ['establishment'],
    release: pulsePlan(undefined),
  });
  await admitRespondent(ctx, {
    collectionId: weekly.id,
    respondent: { personId: employee.personId, userId },
    group: { establishment: story.relationship(employee.relationshipKey).establishmentId },
  });
}

export const demo: DemoSeed = { dependsOn: [], seed };
