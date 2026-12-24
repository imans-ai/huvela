/**
 * The Brazil pack's part of the `time-off` area's demo: the Brazilian vacation cases, added through
 * the `programming` group's own commands. Runs after every other part of the area, in a demo
 * Organization only.
 *
 * - Every employee of the Brazilian Legal Entities with two or more years of service gets an
 *   opening state whose anchor is the period before the one still inside its concession window,
 *   recorded as fully taken: the story's older history is not invented, and nobody starts with
 *   years of overdue vacation. Everyone else is replayed from admission.
 * - `shift-leader-night` (Francisco Uchoa): the anchor period is left untaken, so its lot is
 *   overdue; it is programmed from about A+15 as an exception, confirmed with the late days
 *   counted, and its notice is on HR's "notice to issue" list.
 * - `sales-representative` (Aline Moraes): the 13th advance asked for in January; a split of 14
 *   and 6 days with 10 days sold, on HR's "to program" list: confirming it asks her Acceptance.
 * - `operator-3` (Antônio Farias) and `sales-representative-2` (Felipe Brandão) keep their vested
 *   days, so the risk list shows them from the story's dates.
 * - The intern's recess, the officer without a statutory lot and the terminated representative's
 *   settlement need nothing seeded: they are read.
 *
 * The demo loader holds no Grant and cannot produce Documents, so the programming group's demo
 * seams (`seed*`) write with the loader's authority and leave the paperwork to HR's lists; the
 * review, the exception gate, the audit and the Absences are the commands' own.
 *
 * Start dates are moved forward a day at a time until the pack reports no `error` (a holiday or a
 * rest day two days ahead), so the seed works whatever weekday the anchor falls on. Every
 * `exception` or `needs_review` left is decided with a reason written as HR would.
 */
import type { DemoRelationship, DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { reconcileRelationship } from '../entitlements/reconcile';
import type { PeriodInput } from '../programming';
import { vacationRulesFor } from '../programming/facts';
import { regimeLots } from '../programming/links';
import { seedVacationOpening } from '../programming/opening';
import { seedVacationProgramming } from '../programming/programming';
import { seedPreview } from '../programming/reads';
import { seedManausShutdown } from '../programming/collective/demo';
import { seedThirteenthAdvance } from '../programming/thirteenth';

const CLT = 'br.clt_vacation';

/** Whole years of service from `start` to `on`. */
function yearsBetween(start: LocalDate, on: LocalDate): number {
  let years = 0;
  while (LocalDate.compare(LocalDate.addYears(start, years + 1), on) <= 0) years++;
  return years;
}

/** Periods of the given lengths from `from`, each next one `gap` days after the previous ends. */
function periodsFrom(from: LocalDate, lengths: readonly number[], gap: number): PeriodInput[] {
  const periods: PeriodInput[] = [];
  let start = from;
  for (const length of lengths) {
    const period = { startsOn: start, endsOn: LocalDate.addDays(start, length - 1) };
    periods.push(period);
    start = LocalDate.addDays(period.endsOn, gap + 1);
  }
  return periods;
}

/** The first start on or after `from` (within two weeks) whose review has no error, with the review's open checks. */
async function placeable(ctx: CommandContext, input: { relationshipId: Id; lotId: Id; lengths: readonly number[]; gap: number; from: LocalDate; soldDays: number; noticeOn: LocalDate }) {
  for (let shift = 0; shift < 14; shift++) {
    const periods = periodsFrom(LocalDate.addDays(input.from, shift), input.lengths, input.gap);
    const review = await seedPreview(ctx, { relationshipId: input.relationshipId, lotId: input.lotId, periods, soldDays: input.soldDays, noticeOn: input.noticeOn });
    if (review.status === 'reviewed' && !review.issues.some(issue => issue.level === 'error')) {
      return { periods, open: review.issues.filter(issue => issue.level === 'exception' || issue.level === 'needs_review') };
    }
  }
  return null;
}

const REASONS: Readonly<Record<string, string>> = {
  after_concession_deadline: 'Férias vencidas: programadas assim que a produção liberou o colaborador; dobra a cargo da folha.',
  short_notice: 'Aviso entregue em papel ao colaborador, com sua concordância.',
  start_rest_day_unknown: 'Escala conferida com a liderança do turno: o início não antecede o repouso.',
  cash_out_late: 'Pedido de abono feito por escrito dentro do prazo, registrado agora.',
  student_school_calendar: 'Calendário escolar conferido com a declaração da escola.',
};
const decide = (open: readonly { code: string; periodIndex: number | null }[]) =>
  open.map(issue => ({ code: issue.code, periodIndex: issue.periodIndex, reason: REASONS[issue.code] ?? 'Situação conferida pelo RH.' }));

/**
 * The relationships the people port knows (the runner's bare test context knows none) in the Legal
 * Entities whose Country Pack serves the CLT regime, asked through the vacation port.
 */
async function brazilian(ctx: CommandContext, story: DemoStory): Promise<DemoRelationship[]> {
  const entities = new Set<Id>();
  for (const entity of story.legalEntities) {
    const rules = await vacationRulesFor(ctx, entity.id, story.anchor).catch(() => null);
    if (rules?.regimes.includes(CLT)) entities.add(entity.id);
  }
  const known: DemoRelationship[] = [];
  for (const relationship of story.relationships) {
    if (!entities.has(relationship.legalEntityId) || relationship.draft) continue;
    if (await people(ctx).employment(ctx, { relationshipId: relationship.id })) known.push(relationship);
  }
  return known;
}

/** The opening state of the long-serving employees, then the replay of everyone. */
async function seedLots(ctx: CommandContext, story: DemoStory, relationships: readonly DemoRelationship[], untaken: ReadonlySet<string>): Promise<void> {
  const anchor = story.anchor;
  for (const relationship of relationships) {
    const current = LocalDate.compare(relationship.start, anchor) <= 0 && (relationship.end === null || LocalDate.compare(relationship.end, anchor) >= 0);
    const years = current ? yearsBetween(relationship.start, anchor) : 0;
    if (relationship.kind === 'employee' && years >= 2) {
      await seedVacationOpening(ctx, {
        relationshipId: relationship.id,
        regimeCode: CLT,
        sequence: years - 1,
        earnFrom: LocalDate.addYears(relationship.start, years - 2),
        daysTaken: untaken.has(relationship.key) ? 0 : 30,
        daysSold: 0,
        unjustifiedAbsences: 0,
        id: story.id(`time-off:vacation-opening:${relationship.key}`),
      });
    }
    else {
      await reconcileRelationship(ctx, relationship.id, anchor);
    }
  }
}

async function seedOverdue(ctx: CommandContext, story: DemoStory): Promise<void> {
  const relationship = story.relationship('relationship:shift-leader-night');
  const lots = await regimeLots(ctx, { relationshipId: relationship.id, asOf: story.anchor });
  const overdue = lots.find(lot => lot.regimeCode === CLT && lot.state === 'vested' && lot.useBy !== null && LocalDate.compare(lot.useBy, story.anchor) < 0 && lot.available >= 30);
  if (!overdue) return;
  const noticeOn = story.date({ days: -16 });
  const found = await placeable(ctx, { relationshipId: relationship.id, lotId: overdue.id, lengths: [30], gap: 0, from: story.date({ days: 15 }), soldDays: 0, noticeOn });
  if (!found) return;
  await seedVacationProgramming(ctx, {
    relationshipId: relationship.id,
    lotId: overdue.id,
    periods: found.periods,
    noticeOn,
    note: 'Férias vencidas programadas após acerto com a supervisão da planta.',
    exceptions: decide(found.open),
    id: story.id('time-off:vacation:francisco-overdue'),
  });
}

async function seedSplitWithCashOut(ctx: CommandContext, story: DemoStory): Promise<void> {
  const relationship = story.relationship('relationship:sales-representative');
  const lots = await regimeLots(ctx, { relationshipId: relationship.id, asOf: story.anchor });
  const lot = lots.find(item => item.regimeCode === CLT && item.state === 'vested' && item.available >= 30 && (item.useBy === null || LocalDate.compare(item.useBy, story.anchor) >= 0));
  if (!lot) return;
  const from = story.date({ days: 35 });
  // Keep both starts on the same weekday so shifting the pair can clear weekly rest days.
  const found = await placeable(ctx, { relationshipId: relationship.id, lotId: lot.id, lengths: [14, 6], gap: 63, from, soldDays: 10, noticeOn: story.anchor });
  if (!found) return;
  // The advance is elected in January of the year the first period starts in, which can be the year
  // after `from` when the story's anchor is late in the year; it is only seeded once that January
  // has passed.
  const first = [...found.periods].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn))[0];
  const january = LocalDate.of(LocalDate.parts(first ? first.startsOn : from).year, 1, 15);
  const elected = LocalDate.compare(january, story.anchor) <= 0;
  if (elected) await seedThirteenthAdvance(ctx, { relationshipId: relationship.id, requestedOn: january, id: story.id('time-off:thirteenth:aline') });
  await seedVacationProgramming(ctx, {
    relationshipId: relationship.id,
    lotId: lot.id,
    periods: found.periods,
    soldDays: 10,
    soldWithPeriod: 1,
    soldRequestedOn: LocalDate.min(LocalDate.addDays(lot.earnTo, -30), story.anchor),
    thirteenthAdvance: elected,
    noticeOn: story.anchor,
    note: 'Divisão combinada com a coordenação comercial para cobrir o fechamento do trimestre.',
    exceptions: decide(found.open),
    id: story.id('time-off:vacation:aline-split'),
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const relationships = await brazilian(ctx, story);
    if (relationships.length === 0) return;
    await seedLots(ctx, story, relationships, new Set(['relationship:shift-leader-night']));
    await seedOverdue(ctx, story);
    await seedSplitWithCashOut(ctx, story);
    await seedManausShutdown(ctx, story);
  },
};
