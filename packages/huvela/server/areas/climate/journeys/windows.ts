import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineAudience, parseAudienceDefinition } from '../../../kernel/audience';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { openCollection, organizationMinimum, surveyMeetsMinimum } from '../../../kernel/questionnaire';
import { schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { climateMinimum, roundPlan } from '../rounds/domain/rules';
import { roundKind, roundOpened } from '../rounds/kinds';
import { type RoundRow, closeNow, findRound } from '../rounds/rounds';
import { climateRound } from '../rounds/schema';
import { bankByKey } from '../surveys/bank';
import { revisionItems } from '../surveys/domain/content';
import { actorLabel } from '../surveys/kinds';
import { latestRevision } from '../surveys/surveys';
import { climateJourneyWindow } from './schema';
import { journeyClose } from './triggers';

export const midnight = (date: LocalDate): Instant => Instant.startOfDay(date, TimeZone.utc);

function quarterOf(date: LocalDate) {
  const month = Number(date.slice(5, 7));
  const quarter = Math.floor((month - 1) / 3);
  const startsOn = LocalDate.parse(`${date.slice(0, 4)}-${['01', '04', '07', '10'][quarter]}-01`);
  return { startsOn, endsOn: LocalDate.addMonths(startsOn, 3) };
}

export function windowOf(dueOn: LocalDate) {
  const window = quarterOf(dueOn);
  return dueOn >= LocalDate.addDays(window.endsOn, -7) ? quarterOf(window.endsOn) : window;
}

type Window = typeof climateJourneyWindow.$inferSelect;

async function scheduleClose(ctx: CommandContext, window: Window, due: Instant) {
  await schedule(ctx, journeyClose, { subject: { kind: roundKind, id: window.roundId }, key: window.id, due, payload: { windowId: window.id } });
}

/** The caller locks the Series so creation and admission into a window serialize. */
export async function journeyWindow(ctx: CommandContext, series: { id: Id; surveyId: Id }, bounds: ReturnType<typeof windowOf>): Promise<RoundRow | null> {
  const organizationId = ctx.organization.id;
  const [existing] = await ctx.tx.select().from(climateJourneyWindow).where(and(
    eq(climateJourneyWindow.organizationId, organizationId), eq(climateJourneyWindow.seriesId, series.id), eq(climateJourneyWindow.startsOn, bounds.startsOn),
  ));
  if (existing) return findRound(ctx, existing.roundId, { lock: true });
  if (Instant.compare(ctx.clock.now(), midnight(bounds.endsOn)) >= 0) return null;
  const revision = await latestRevision(ctx, series.surveyId);
  if (!revision) return null;
  const minimum = climateMinimum((await organizationMinimum(ctx, { family: 'survey' })).minGroupSize);
  // Journey windows only release the Organization total. The cohort accrues by occurrence, never
  // by adding the people of a second window or by exposing a changing breakdown vocabulary.
  const plan = roundPlan({ dimensions: [], minimum, frequent: false, items: revisionItems(revision.content, await bankByKey(ctx)) });
  const collection = await openCollection(ctx, {
    versionId: revision.questionnaireVersionId, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment',
    minGroupSize: minimum, dimensions: plan.dimensions,
    release: { views: plan.views, bands: plan.bands, composites: plan.composites },
  });
  const audience = await defineAudience(ctx, { definition: parseAudienceDefinition({
    groups: [[{ kind: 'relationship_kind', values: ['employee', 'intern', 'officer'] }]], persons: [], exclusions: { groups: [], persons: [] },
  }), owner: 'climate' });
  const closesAt = midnight(bounds.endsOn);
  const actor = actorLabel(ctx);
  const [round] = await ctx.tx.insert(climateRound).values({
    organizationId, surveyId: series.surveyId, seriesId: series.id, surveyRevision: revision.number,
    questionnaireVersionId: revision.questionnaireVersionId, collectionId: collection.id,
    audienceId: audience.audienceId, audienceVersionId: audience.version,
    state: 'open', identityMode: 'anonymous', opensAt: midnight(bounds.startsOn), openedAt: ctx.clock.now(),
    closesAt, shareOn: bounds.endsOn, scheduledBy: actor, openedBy: actor, minimum: collection.minGroupSize,
    totalOnly: true, inScope: 0, reachable: 0,
    releasePlan: { dimensions: plan.dimensions, views: plan.views, composites: plan.composites },
  }).returning();
  const [window] = await ctx.tx.insert(climateJourneyWindow).values({ organizationId, seriesId: series.id, roundId: round!.id, ...bounds }).returning();
  const subject = { kind: roundKind, id: round!.id };
  await scheduleClose(ctx, window!, closesAt);
  await publish(ctx, roundOpened, { subject, data: { roundId: round!.id } });
  await recordAuditEvent(ctx, {
    action: 'climate.journey_window.opened', subject,
    changes: [{ table: climateJourneyWindow, id: window!.id, fields: [climateJourneyWindow.roundId] }, { table: climateRound, id: round!.id, fields: [climateRound.state] }],
  });
  return round!;
}

export async function closeJourneyWindow(ctx: CommandContext, windowId: Id): Promise<void> {
  const [window] = await ctx.tx.select().from(climateJourneyWindow)
    .where(and(eq(climateJourneyWindow.organizationId, ctx.organization.id), eq(climateJourneyWindow.id, windowId)));
  if (!window) return;
  const round = await findRound(ctx, window.roundId, { lock: true });
  if (round.state !== 'open' || !round.collectionId || Instant.compare(ctx.clock.now(), round.closesAt) < 0) return;
  const extendedEnd = LocalDate.addMonths(window.endsOn, 3);
  if (round.closesAt === midnight(window.endsOn) && Instant.compare(ctx.clock.now(), midnight(extendedEnd)) < 0
    && !(await surveyMeetsMinimum(ctx, round.collectionId))) {
    const closesAt = midnight(extendedEnd);
    await ctx.tx.update(climateRound).set({ closesAt, shareOn: extendedEnd, version: round.version + 1 }).where(eq(climateRound.id, round.id));
    await scheduleClose(ctx, window, closesAt);
    await recordAuditEvent(ctx, {
      action: 'climate.journey_window.extended', subject: { kind: roundKind, id: round.id },
      changes: [{ table: climateRound, id: round.id, fields: [{ column: climateRound.closesAt, from: round.closesAt, to: closesAt }] }],
    });
    return;
  }
  await closeNow(ctx, round);
}
