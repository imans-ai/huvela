/**
 * The daily digest of the service clocks: one Due Work per owner per day, never one per Candidacy.
 * The owner is the lead recruiter of an Opening, who owns its stage dwell clocks; the
 * digest counts the active Candidacies of the live Openings they lead that have waited in their
 * stage longer than the stage expects, flags not counted (a flag pauses the clock). There are no
 * scorecard or review clocks.
 *
 * The Notification carries counts and a date, never a name or an Opening, so it says nothing of a
 * confidential Opening to anyone; the board shows which Candidacies they are.
 *
 * A Candidacy arrival or a new lead assignment starts the chain; it goes on each morning while the
 * person leads a live Opening.
 */
import { and, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate, LocalTime, TimeZone, today } from '../../../kernel/time';
import { PARTICIPATE, WORKLIST_PAGE, recruitingToday } from '../configuration/kinds';
import { recruitingOpening, recruitingOpeningMember } from '../openings/schema';
import { inOrdinaryUse } from './access';
import { stageClocks } from './clocks';
import { dailyDigestWork, digestKind } from './kinds';
import { recruitingCandidacy } from './schema';

/** The hour the digest runs at, in the zone of the Legal Entity the chain started from. */
const DIGEST_TIME = LocalTime.of(7, 0);

export const dailyDigestType = defineNotificationType({
  key: 'recruiting.daily_digest',
  labelKey: 'huvela.recruiting.candidacies.notifications.daily_digest.label',
  titleKey: 'huvela.recruiting.candidacies.notifications.daily_digest.title',
  bodyKey: 'huvela.recruiting.candidacies.notifications.daily_digest.body',
  descriptionKey: 'huvela.recruiting.candidacies.notifications.daily_digest.description',
  categoryKey: 'huvela.recruiting.candidacies.notifications.category',
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { overdue: null, openings: null, digestOn: null },
  capability: PARTICIPATE,
  link: () => WORKLIST_PAGE,
});

/** Arrivals and recurring runs schedule tomorrow; a new lead starts on the assignment date. */
export async function ensureDigest(ctx: CommandContext, input: { personId: Id; legalEntityId: Id }, effectiveOn?: LocalDate): Promise<void> {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const localToday = today(ctx.clock, entity.timeZone);
  const date = effectiveOn === undefined
    ? LocalDate.addDays(localToday, 1)
    : (LocalDate.isBefore(effectiveOn, localToday) ? localToday : effectiveOn);
  const scheduleOn = (on: LocalDate) => {
    const morning = Instant.fromLocal(on, DIGEST_TIME, entity.timeZone);
    // Team membership is evaluated on the Recruiting date (UTC). Even in an eastern zone,
    // don't consume the day's work before an assignment dated that day can be seen.
    const starts = Instant.startOfDay(on, TimeZone.utc);
    return schedule(ctx, dailyDigestWork, {
      subject: { kind: digestKind, id: input.personId },
      key: `digest:${input.personId}:${on}`,
      due: Instant.isBefore(morning, starts) ? starts : morning,
      payload: { personId: input.personId, legalEntityId: entity.id },
    });
  };
  const work = await scheduleOn(date);
  // The recipient may have already run today's digest (even as a no-op). Restart the chain
  // without delivering a second digest for that date.
  if (effectiveOn !== undefined && work.status === 'done') await scheduleOn(LocalDate.addDays(date, 1));
}

/** The live Openings the person leads as recruiter today. */
async function ledOpenings(ctx: OperationContext, personId: Id): Promise<Id[]> {
  const on = recruitingToday(ctx);
  const rows = await ctx.tx.select({ id: recruitingOpening.id }).from(recruitingOpeningMember)
    .innerJoin(recruitingOpening, and(eq(recruitingOpening.organizationId, recruitingOpeningMember.organizationId), eq(recruitingOpening.id, recruitingOpeningMember.openingId)))
    .where(and(
      eq(recruitingOpeningMember.organizationId, ctx.organization.id),
      eq(recruitingOpeningMember.personId, personId),
      eq(recruitingOpeningMember.role, 'recruiter'),
      eq(recruitingOpeningMember.lead, true),
      lte(recruitingOpeningMember.validFrom, on),
      or(isNull(recruitingOpeningMember.validTo), gt(recruitingOpeningMember.validTo, on)),
      inArray(recruitingOpening.state, ['open', 'paused']),
    ));
  return [...new Set(rows.map(row => row.id))];
}

interface DigestContent {
  /** The live Openings the person leads. */
  readonly openings: readonly Id[];
  /** Their active Candidacies past the stage's expected business days, with the clock running. */
  readonly overdue: readonly { readonly candidacyId: Id; readonly openingId: Id; readonly elapsed: number; readonly expected: number }[];
}

/** What a person's digest holds today. */
async function digestOf(ctx: OperationContext, personId: Id): Promise<DigestContent> {
  const openings = await ledOpenings(ctx, personId);
  if (openings.length === 0) return { openings, overdue: [] };
  const rows = await ctx.tx.select().from(recruitingCandidacy).where(and(
    eq(recruitingCandidacy.organizationId, ctx.organization.id),
    inArray(recruitingCandidacy.openingId, openings),
    eq(recruitingCandidacy.state, 'active'),
    inOrdinaryUse(ctx),
  ));
  const clocks = await stageClocks(ctx, rows);
  const overdue = rows.flatMap((row) => {
    const clock = clocks.get(row.id);
    if (!clock || clock.status !== 'running' || !clock.overdue || clock.expected === null) return [];
    return [{ candidacyId: row.id, openingId: row.openingId, elapsed: clock.elapsed, expected: clock.expected }];
  });
  return { openings, overdue };
}

/**
 * The handler of `recruiting.dailyDigest`: tells the owner how many Candidacies wait past their
 * clock (nothing when none does), then schedules tomorrow's while they lead a live Opening. A run
 * that is late collapses into today's digest.
 */
export async function runDigest(ctx: CommandContext, payload: { personId: Id; legalEntityId: Id }): Promise<void> {
  const content = await digestOf(ctx, payload.personId);
  if (content.openings.length === 0) return;
  const on = recruitingToday(ctx);
  if (content.overdue.length > 0) {
    await emit(ctx, {
      type: dailyDigestType,
      recipients: [{ personId: payload.personId }],
      subject: { kind: digestKind, id: payload.personId },
      params: { overdue: content.overdue.length, openings: new Set(content.overdue.map(item => item.openingId)).size, digestOn: on },
      key: `recruiting:digest:${payload.personId}:${on}`,
    });
  }
  await ensureDigest(ctx, payload);
}
