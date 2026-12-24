/**
 * Operation group `results`'s part of the `climate` area's demo: the past Rounds' results shared in
 * stages, a trend and one Drop Signal, through the entry point.
 *
 * - The annual climate survey was shared with everyone a month after it closed.
 * - The Manaus plant's pulse of last quarter reached managers, then everyone.
 * - A second pulse Round, two months before the anchor, answered lower on the manager question and
 *   on eNPS across the plant: closing it raised Drop Signals against last quarter's Round (the
 *   plant's total, "a change worth reviewing"). It reached managers and its promised date has
 *   passed, so the plant reads "Results not shared yet".
 * - The HR analyst holds the listening owner profile over the group (given by the People manager),
 *   so the results pages can be seen in the demo; the administrator persona designs the Surveys.
 *
 * The cast without a persona answers under one fictional respondent Host User and the plant
 * workers without a Host User are not reachable, as in the `rounds` part.
 */
import { and, desc, eq } from 'drizzle-orm';
import { type DemoStory, at } from '../../../demo';
import { PERSONA_USER_PREFIX, grantAccess, linkedUsersOf, listProfiles } from '../../../kernel/access';
import { type CommandContext, withActor } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type AnswerValue, submitAnswers } from '../../../kernel/questionnaire';
import { Duration } from '../../../kernel/quantities';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { DEMO_SURVEYS, listeningOwner } from '../surveys/demo';
import { itemIdOf } from '../surveys/domain/content';
import { LISTENING_OWNER_PROFILE } from '../surveys/kinds';
import { climateSurvey } from '../surveys/schema';
import { SHIPPED_TEMPLATES } from '../surveys/templates';
import type { Reach } from '../rounds/opening';
import { closeNow, findRound, openNow, scheduleRound } from '../rounds/rounds';
import { climateRound, climateRoundAudience } from '../rounds/schema';
import type { SharingStage } from './domain/compare';
import { shareUpTo } from './sharing';
import { recordDropSignals } from './signals';

const RESPONDENT = 'demo-respondent:climate';
const WITHOUT_USER = ['operator-3', 'operator-6', 'operator-7', 'operator-night', 'apprentice', 'operator-on-sick-leave', 'recent-hire-on-trial'];
const PLANT_UNITS = ['unit:production', 'unit:maintenance', 'unit:quality', 'unit:manaus-plant'];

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

const nine = (date: LocalDate) => Instant.plus(Instant.startOfDay(date, TimeZone.parse('America/Sao_Paulo')), Duration.hours(9));

function unitKeyOf(story: DemoStory, personId: Id): string {
  const relationship = story.relationships.find(item => item.personId === personId && item.end === null)
    ?? story.relationships.find(item => item.personId === personId);
  return story.units.find(unit => unit.id === relationship?.unitId)?.key ?? '';
}

/** The second pulse's answers: the plant answers the manager question low and recommends the company less. */
function answersFor(items: readonly string[], unit: string, n: number): Record<string, AnswerValue> {
  const production = unit === 'unit:production';
  const plant = PLANT_UNITS.includes(unit);
  const answers: Record<string, AnswerValue> = {};
  items.forEach((item, index) => {
    const spread = (n * 7 + index * 3) % 5;
    if (item.startsWith('x_')) return;
    if (item === 'b_enps_1') {
      answers[item] = production ? [1, 3, 5, 6, 4][spread]! : plant ? [4, 6, 7, 8, 3][spread]! : [7, 8, 9, 10, 9][spread]!;
      return;
    }
    if (item === 'b_manager_1') {
      answers[item] = plant ? [1, 2, 2, 3, 2][spread]! : [4, 5, 3, 4, 5][spread]!;
      return;
    }
    const low = production && (item.startsWith('b_workload_') || item.startsWith('b_voice_respect_'));
    answers[item] = low ? [1, 2, 2, 3, 1][spread]! : plant ? [3, 4, 3, 4, 2][spread]! : [4, 5, 3, 4, 5][spread]!;
  });
  return answers;
}

async function surveyIdOf(ctx: CommandContext, template: string): Promise<Id> {
  const [row] = await ctx.tx.select({ id: climateSurvey.id }).from(climateSurvey)
    .where(and(eq(climateSurvey.organizationId, ctx.organization.id), eq(climateSurvey.template, template)));
  if (!row) throw new TypeError(`The demo's ${template} Survey is missing`);
  return row.id;
}

/** The Rounds of a Survey the `rounds` part released, newest first. */
async function releasedRounds(ctx: CommandContext, surveyId: Id) {
  return ctx.tx.select().from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id),
    eq(climateRound.surveyId, surveyId),
    eq(climateRound.state, 'released'),
  )).orderBy(desc(climateRound.closedAt));
}

/** Answers the second pulse as its admitted cast; every ninth one keeps quiet, never in Production. */
async function answer(ctx: CommandContext, story: DemoStory, roundId: Id): Promise<void> {
  const template = SHIPPED_TEMPLATES.find(item => item.key === DEMO_SURVEYS.pulse.template)!;
  const items = template.content.elements.filter(element => element.kind !== 'heading').map(itemIdOf);
  const admitted = await ctx.tx.select().from(climateRoundAudience)
    .where(and(eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.roundId, roundId)));
  const users = await demoReach(story)(ctx, admitted.map(row => row.personId));
  let n = 0;
  for (const row of [...admitted].sort((a, b) => (a.personId < b.personId ? -1 : 1))) {
    if (!row.admissionId) continue;
    n += 1;
    const unit = unitKeyOf(story, row.personId);
    if (n % 9 === 0 && unit !== 'unit:production') continue;
    const userId = users.get(row.personId);
    if (!userId) continue;
    const as = withActor(ctx, { kind: 'user', userId, name: 'Respondente da demonstração' }, ['huvela.self.use']);
    await submitAnswers(as, { admissionId: row.admissionId, answers: answersFor(items, unit, n) });
  }
}

/** Advances a Round's sharing at a past date, through the stages up to `stage`. */
async function shareOn(ctx: CommandContext, roundId: Id, date: LocalDate, stage: SharingStage): Promise<void> {
  await at(ctx, date, async past => shareUpTo(past, await findRound(past, roundId, { lock: true }), stage));
}

/** The HR analyst's listening owner Grant over the group, given by the People manager. */
async function grantListeningOwner(loader: CommandContext, story: DemoStory): Promise<void> {
  const administrator = story.persona('administrator');
  const admin = withActor(loader, { kind: 'user', userId: `${PERSONA_USER_PREFIX}${administrator.key}`, name: administrator.key }, ['huvela.access.manage', 'huvela.access.view']);
  const profile = (await listProfiles(admin, {})).find(item => item.key === LISTENING_OWNER_PROFILE);
  // The development loader registers defaults; harnesses can load the story without them.
  if (!profile) return;
  for (const persona of ['hr_generalist', 'administrator'] as const) {
    await grantAccess(persona === 'administrator' ? loader : admin, {
      userId: `${PERSONA_USER_PREFIX}${persona}`,
      profileId: profile.id,
      justification: 'As pesquisas de clima abrangem todas as empresas do grupo.',
      reason: 'Acompanhamento das pesquisas e dos planos de ação do grupo',
    });
  }
}

async function seed(loader: CommandContext, story: DemoStory): Promise<void> {
  const ctx = listeningOwner(loader, story);
  const annualSurvey = await surveyIdOf(ctx, DEMO_SURVEYS.annual.template);
  const pulseSurvey = await surveyIdOf(ctx, DEMO_SURVEYS.pulse.template);
  const [annual] = await releasedRounds(ctx, annualSurvey);
  const [pulse] = await releasedRounds(ctx, pulseSurvey);
  if (!annual || !pulse || !pulse.seriesId) throw new TypeError('The demo\'s past climate Rounds are missing');

  await shareOn(ctx, annual.id, story.date({ months: -5 }), 'everyone');
  await shareOn(ctx, pulse.id, story.date({ months: -3, days: 18 }), 'managers');
  await shareOn(ctx, pulse.id, story.date({ months: -3, days: 21 }), 'everyone');

  // The second pulse Round of the Series: lower, raising Drop Signals when it closes.
  const plant = {
    groups: [[{ kind: 'unit', values: [story.unit('unit:manaus-plant').id], descendants: true }, { kind: 'relationship_kind', values: ['employee'] }]],
    persons: [],
    exclusions: { groups: [], persons: [] },
  };
  const opens = story.date({ months: -2 });
  const roundId = await at(ctx, opens, async (past) => {
    const scheduled = await scheduleRound(past, {
      surveyId: pulseSurvey,
      seriesId: pulse.seriesId,
      identityMode: 'anonymous',
      audience: plant,
      dimensions: ['unit_top', 'reporting_group'],
      unitLevel: 2,
      opensAt: past.clock.now(),
      closesAt: nine(story.date({ months: -2, days: 14 })),
      shareOn: story.date({ months: -2, days: 21 }),
    });
    await openNow(past, await findRound(past, scheduled.id, { lock: true }), demoReach(story));
    await answer(past, story, scheduled.id);
    return scheduled.id;
  });
  await at(ctx, story.date({ months: -2, days: 14 }), async (past) => {
    await closeNow(past, await findRound(past, roundId, { lock: true }));
    await recordDropSignals(past, roundId);
  });
  await shareOn(ctx, roundId, story.date({ months: -2, days: 18 }), 'managers');

  await grantListeningOwner(loader, story);
}

export const demo = { seed };
