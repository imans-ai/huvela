/**
 * Operation group `rounds`'s part of the `climate` area's demo: Survey Rounds written in the past
 * through `at`, answered as the cast and closed through the entry point, so their Releases are real
 * and suppression decides what the screens show.
 *
 * - The annual climate survey, two quarters before the anchor, to the group's employees, broken
 *   down by `unit_top` (Operations, Commercial, Corporate), Legal Entity and tenure band.
 * - A quarterly pulse Series of the Manaus plant, whose Round last quarter breaks the plant down
 *   into Reporting Groups: Production, and the other teams (Maintenance, Quality and the plant's
 *   own staff) merged into a residual. Production answers low on workload and on voice.
 * - The pulse's current Round, opened eight days before the anchor and still collecting: some have
 *   answered, the employee persona has not.
 *
 * Part of the plant cast has no Host User: they are in scope and not reachable, so Survey Coverage
 * is below 100%. Until Host Users are linked to the whole cast, the cast's other members answer
 * under one fictional respondent Host User; the personas answer as themselves.
 */
import { and, eq } from 'drizzle-orm';
import { type DemoStory, at } from '../../../demo';
import { linkedUsersOf } from '../../../kernel/access';
import { type CommandContext, withActor } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type AnswerValue, submitAnswers } from '../../../kernel/questionnaire';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { DEMO_SURVEYS, listeningOwner } from '../surveys/demo';
import { itemIdOf } from '../surveys/domain/content';
import { climateSurvey } from '../surveys/schema';
import { SHIPPED_TEMPLATES } from '../surveys/templates';
import { publishSurvey, saveSurveyDraft } from '../surveys/surveys';
import { onSuggestionWindowDue, startSuggestionBox, submitFor } from './listening';
import type { Reach } from './opening';
import { closeNow, findRound, openNow, scheduleRound } from './rounds';
import { climateRoundAudience } from './schema';
import { saveSeries } from './series';

/** The Host User the cast without a persona answers under in the demo. */
const RESPONDENT = 'demo-respondent:climate';
/** Plant workers with no Host User: in scope, never reachable. */
const WITHOUT_USER = ['operator-3', 'operator-6', 'operator-7', 'operator-night', 'apprentice', 'operator-on-sick-leave', 'recent-hire-on-trial'];

const EMPLOYEES = [{ kind: 'relationship_kind', values: ['employee'] }];

const COMMENTS = [
  'Mais pausas no turno da noite, a linha 2 não para.',
  'Ferramentas melhores na manutenção preventiva.',
  'Treinamento para quem acabou de entrar no setor.',
  'Ônibus fretado mais cedo para o primeiro turno.',
  'Feedback mais frequente da liderança.',
  'Planejamento de férias com mais antecedência.',
  'Menos reuniões e mais tempo para concluir as entregas.',
  'Comunicação mais clara sobre as metas do trimestre.',
  'Revisar a escala nos picos de produção.',
  'Mais reconhecimento pelo trabalho de bastidores.',
  'Integração melhor entre Vendas e Operações.',
  'Ar-condicionado no refeitório da fábrica.',
  'Mais transparência nos critérios de promoção.',
  'Sistema de chamados mais rápido para a TI.',
  'Trocar os avisos impressos por um mural atualizado.',
  'Consertar a iluminação perto da expedição.',
  'Mais opções no refeitório nos fins de semana.',
  'Reservar tempo para aprender com outras equipes.',
  'Divulgar as mudanças de horário com antecedência.',
  'Organizar a entrega de uniformes por turno.',
];

/** The demo cast's reach: the personas' own Host Users, one fictional user for the rest, none for the plant workers without one. */
function demoReach(story: DemoStory): Reach {
  const without = new Set(WITHOUT_USER.map(slug => story.relationship(`relationship:${slug}`).personId));
  return async (ctx, personIds) => {
    const linked = await linkedUsersOf(ctx, personIds);
    const users = new Map<Id, string>();
    for (const personId of personIds) {
      const user = linked.get(personId) ?? (without.has(personId) ? null : RESPONDENT);
      if (user) users.set(personId, user);
    }
    return users;
  };
}

/** The 09:00 São Paulo instant of a story date, as `at` reads it. */
const nine = (date: LocalDate) => Instant.plus(Instant.startOfDay(date, TimeZone.parse('America/Sao_Paulo')), Duration.hours(9));

/** The unit an answering Person works in, from the story, to shape their answers. */
function unitKeyOf(story: DemoStory, personId: Id): string {
  const relationship = story.relationships.find(item => item.personId === personId && item.end === null)
    ?? story.relationships.find(item => item.personId === personId);
  return story.units.find(unit => unit.id === relationship?.unitId)?.key ?? '';
}

/** Deterministic answers: Production low on workload and voice, the plant middling, the offices higher. */
function answersFor(items: readonly string[], unit: string, n: number): Record<string, AnswerValue> {
  const production = unit === 'unit:production';
  const plant = production || unit === 'unit:maintenance' || unit === 'unit:quality' || unit === 'unit:manaus-plant';
  const answers: Record<string, AnswerValue> = {};
  items.forEach((item, index) => {
    const spread = (n * 7 + index * 3) % 5;
    if (item.startsWith('x_')) return;
    if (item === 'b_mood_1') {
      answers[item] = ['very_low', 'low', 'okay', 'good', 'very_good'][spread]!;
      return;
    }
    if (item === 'b_enps_1') {
      answers[item] = production ? [2, 4, 6, 7, 5][spread]! : plant ? [6, 7, 8, 9, 5][spread]! : [7, 8, 9, 10, 9][spread]!;
      return;
    }
    const low = production && (item.startsWith('b_workload_') || item.startsWith('b_voice_respect_'));
    const point = low ? [1, 2, 2, 3, 1][spread]! : plant ? [3, 4, 3, 4, 2][spread]! : [4, 5, 3, 4, 5][spread]!;
    // The negatively worded item reads the other way.
    answers[item] = item === 'b_workload_3' ? 6 - point : point;
  });
  return answers;
}

async function surveyIdOf(ctx: CommandContext, template: string): Promise<Id> {
  const [row] = await ctx.tx.select({ id: climateSurvey.id }).from(climateSurvey)
    .where(and(eq(climateSurvey.organizationId, ctx.organization.id), eq(climateSurvey.template, template)));
  if (!row) throw new TypeError(`The demo's ${template} Survey is missing`);
  return row.id;
}

/** Answers a Round as its admitted cast, every `skip`-th one excepted, and those `silent` never. */
async function answer(ctx: CommandContext, story: DemoStory, input: { roundId: Id; template: string; skip: number; silent: ReadonlySet<Id>; comments: boolean }): Promise<void> {
  const template = SHIPPED_TEMPLATES.find(item => item.key === input.template)!;
  const items = template.content.elements.filter(element => element.kind !== 'heading').map(itemIdOf);
  const admitted = await ctx.tx.select().from(climateRoundAudience)
    .where(and(eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.roundId, input.roundId)));
  const reach = demoReach(story);
  const users = await reach(ctx, admitted.map(row => row.personId));
  let n = 0;
  let written = 0;
  for (const row of [...admitted].sort((a, b) => (a.personId < b.personId ? -1 : 1))) {
    if (!row.admissionId || input.silent.has(row.personId)) continue;
    n += 1;
    const unit = unitKeyOf(story, row.personId);
    // Production and Logistics always answer, so their groups reach their minimums.
    if (n % input.skip === 0 && unit !== 'unit:production' && unit !== 'unit:logistics') continue;
    const userId = users.get(row.personId);
    if (!userId) continue;
    const as = withActor(ctx, { kind: 'user', userId, name: 'Respondente da demonstração' }, ['huvela.self.use']);
    const answers = answersFor(items, unit, n);
    const comment = input.comments && items.includes('x_improve') ? COMMENTS[written] : undefined;
    if (comment) {
      answers.x_improve = comment;
      written += 1;
    }
    await submitAnswers(as, { admissionId: row.admissionId, answers });
  }
}

async function runRound(ctx: CommandContext, story: DemoStory, input: {
  surveyId: Id;
  seriesId: Id | null;
  audience: unknown;
  dimensions: readonly string[];
  unitLevel: number;
  opens: LocalDate;
  closes: LocalDate;
  shareOn: LocalDate;
  shareReportingGroup?: boolean;
  template: string;
  skip: number;
  silent: ReadonlySet<Id>;
  close: boolean;
}): Promise<void> {
  const roundId = await at(ctx, input.opens, async (past) => {
    const scheduled = await scheduleRound(past, {
      surveyId: input.surveyId,
      seriesId: input.seriesId,
      identityMode: 'anonymous',
      audience: input.audience,
      dimensions: input.dimensions,
      unitLevel: input.unitLevel,
      opensAt: past.clock.now(),
      closesAt: nine(input.closes),
      shareOn: input.shareOn,
      shareReportingGroup: input.shareReportingGroup ?? false,
    });
    await openNow(past, await findRound(past, scheduled.id, { lock: true }), demoReach(story));
    await answer(past, story, { roundId: scheduled.id, template: input.template, skip: input.skip, silent: input.silent, comments: input.template === 'general_climate' });
    return scheduled.id;
  });
  if (!input.close) return;
  await at(ctx, input.closes, async past => closeNow(past, await findRound(past, roundId, { lock: true })));
}

async function seedSuggestionBox(ctx: CommandContext, story: DemoStory) {
  const current = LocalDate.parse(`${story.date({}).slice(0, 7)}-01`);
  const month = (offset: number) => LocalDate.addMonths(current, offset);
  const first = month(-3);
  const { seriesId } = await at(ctx, LocalDate.addDays(first, 2), past => startSuggestionBox(past, {
    hrContact: 'rh@taruvel.example', ethicsAddress: 'etica@taruvel.example',
  }));
  const cast = story.relationships.filter(row => row.kind === 'employee' && row.start <= first && row.end === null
    && row.key !== 'relationship:sales-representative-restricted');
  async function write(past: CommandContext, count: number) {
    for (const [index, relationship] of cast.slice(0, count).entries()) {
      const userId = `demo-respondent:suggestion:${relationship.personId}`;
      const respondent = withActor(past, { kind: 'user', userId, name: 'Respondente da demonstração' }, ['huvela.self.use']);
      await submitFor(respondent, { personId: relationship.personId, userId,
        text: COMMENTS[index % COMMENTS.length]!, topic: index % 2 ? 'work_environment' : 'processes' });
    }
  }
  await at(ctx, LocalDate.addDays(first, 3), past => write(past, 12));
  await at(ctx, month(-2), past => onSuggestionWindowDue(past, seriesId));
  await at(ctx, LocalDate.addDays(month(-2), 2), past => write(past, 2));
  await at(ctx, month(-1), past => onSuggestionWindowDue(past, seriesId));
  await at(ctx, current, past => onSuggestionWindowDue(past, seriesId));
}

async function seed(loader: CommandContext, story: DemoStory): Promise<void> {
  const ctx = listeningOwner(loader, story);
  const annual = await surveyIdOf(ctx, DEMO_SURVEYS.annual.template);
  const pulse = await surveyIdOf(ctx, DEMO_SURVEYS.pulse.template);
  const plant = {
    groups: [[{ kind: 'unit', values: [story.unit('unit:manaus-plant').id], descendants: true }, ...EMPLOYEES]],
    persons: [],
    exclusions: { groups: [], persons: [] },
  };
  const none = new Set<Id>();

  await runRound(ctx, story, {
    surveyId: annual,
    seriesId: null,
    audience: { groups: [EMPLOYEES], persons: [], exclusions: { groups: [], persons: [] } },
    dimensions: ['unit_top', 'legal_entity', 'tenure_band'],
    unitLevel: 1,
    opens: story.date({ months: -6 }),
    closes: story.date({ months: -6, days: 21 }),
    shareOn: story.date({ months: -6, days: 35 }),
    template: 'general_climate',
    skip: 7,
    silent: none,
    close: true,
  });

  const series = await at(ctx, story.date({ months: -4 }), async past => saveSeries(past, { surveyId: pulse, cadenceDays: 91 }));
  await runRound(ctx, story, {
    surveyId: pulse,
    seriesId: series.id,
    audience: plant,
    dimensions: ['unit_top', 'reporting_group'],
    unitLevel: 2,
    opens: story.date({ months: -3 }),
    closes: story.date({ months: -3, days: 14 }),
    shareOn: story.date({ months: -3, days: 21 }),
    shareReportingGroup: true,
    template: 'pulse',
    skip: 9,
    silent: none,
    close: true,
  });

  // The current Round: collecting, and the employee persona has not answered yet.
  const employee = story.persona('employee').personId;
  await runRound(ctx, story, {
    surveyId: pulse,
    seriesId: series.id,
    audience: plant,
    dimensions: ['unit_top', 'reporting_group'],
    unitLevel: 2,
    opens: story.date({ days: -8 }),
    closes: story.date({ days: 7 }),
    shareOn: story.date({ days: 14 }),
    template: 'pulse',
    skip: 2,
    silent: new Set([employee]),
    close: false,
  });

  await at(ctx, story.date({ months: -2 }), async (past) => {
    const draft = await saveSurveyDraft(past, { template: 'mood' });
    await publishSurvey(past, { surveyId: draft.id });
    const mood = await saveSeries(past, { surveyId: draft.id, cadenceDays: 30 });
    await runRound(past, story, {
      surveyId: draft.id, seriesId: mood.id, audience: plant, dimensions: [], unitLevel: 2,
      opens: story.date({ months: -2 }), closes: story.date({ months: -2, days: 14 }), shareOn: story.date({ months: -2, days: 21 }),
      template: 'mood', skip: 3, silent: none, close: true,
    });
  });
  await seedSuggestionBox(ctx, story);
}

export const demo = { seed };
