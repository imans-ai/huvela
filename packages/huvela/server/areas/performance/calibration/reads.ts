import { type SQL, and, desc, eq, inArray, sql } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { TimeZone, today } from '../../../kernel/time';
import { findCycle } from '../cycles/cycles';
import { performanceReview } from '../cycles/schema';
import { performanceConclusion } from '../reviews/schema';
import { PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, notFound, requirePermission, reviewKind } from '../templates/common';
import { findScale, findTemplateVersion } from '../templates/templates';
import { matrixOf, potentialScaleOf } from '../templates/talent';
import { PERFORMANCE_CALIBRATE, TALENT_READ, reviewSubject } from './access';
import { decisionsOf, effectiveRatings } from './decisions';
import { distribution, isStale, place } from './domain/matrix';
import { performanceCalibrationSession as session, performanceTalentPlacement as placement } from './schema';
import { type Session, sessionOf } from './sessions';

const linkConclusion = and(eq(performanceConclusion.organizationId, performanceReview.organizationId), eq(performanceConclusion.id, performanceReview.conclusionId));

async function boardRows(ctx: OperationContext, row: Session, facilitator: boolean, actor: Id) {
  if (row.reviewIds.length === 0) return [];
  const rows = await readWithAccess(ctx, {
    capability: facilitator ? PERFORMANCE_CALIBRATE : PERFORMANCE_PARTICIPATE,
    subjectKind: reviewKind, subject: reviewSubject, tables: [performanceReview, performanceConclusion],
    fields: { review: ['performance', 'employment'], basic: ['performance'], talent: ['talent'] },
    query: async ({ where, select }) => {
      const entries = await ctx.tx.select({ review: performanceReview, conclusion: performanceConclusion, ...select }).from(performanceReview)
        .innerJoin(performanceConclusion, linkConclusion)
        .where(and(where, eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, row.cycleId), inArray(performanceReview.id, row.reviewIds), sql`${performanceReview.personId} <> ${actor}`,
          facilitator ? undefined : eq(performanceReview.state, 'calibrating')));
      return Promise.all(entries.map(async ({ review, conclusion, ...access }) => {
        const trail = (await decisionsOf(ctx, conclusion.id)).filter(entry => entry.sessionId === row.id);
        const ratings = effectiveRatings(conclusion, trail);
        return { ...access, id: review.id, review,
          basic: { decided: conclusion.decidedCode, suggested: conclusion.suggestedCode, summary: conclusion.summary, overall: ratings.overall, addressed: trail.length > 0, sectionRatings: conclusion.sectionRatings },
          talent: { potential: ratings.potential, trail: trail.map(({ id, action, previous, value, reason, proposedBy, recordedAt }) => ({ id, action, previous, value, reason, proposedBy, recordedAt })), notes: row.notes },
        };
      }));
    },
  });
  return rows.filter(entry => entry.review && entry.basic && entry.allowedBy.rule !== 'break_glass');
}

export const sessions = defineQuery('performance.sessions', async (ctx, input: { cycleId?: Id }) => {
  const actor = await linkedPersonOf(ctx);
  if (!actor) return [];
  const facilitator = ctx.can(PERFORMANCE_CALIBRATE);
  if (!facilitator) requirePermission(ctx, PERFORMANCE_PARTICIPATE);
  const rows = await ctx.tx.select().from(session).where(and(eq(session.organizationId, ctx.organization.id),
    input.cycleId ? eq(session.cycleId, input.cycleId) : undefined)).orderBy(desc(session.createdAt));
  const found = [];
  for (const row of rows) {
    const facilitates = facilitator && row.facilitator === actor;
    if (!facilitates && !(row.state === 'open' && row.participants.includes(actor))) continue;
    if ((await boardRows(ctx, row, facilitates, actor)).length === 0) continue;
    found.push({ id: row.id, name: row.name, cycleId: row.cycleId, state: row.state, version: row.version, facilitates });
  }
  return found;
});

async function sessionBoard(ctx: OperationContext, id: Id) {
  const actor = await linkedPersonOf(ctx);
  if (!actor) throw notFound('performance_calibration_session');
  const row = await sessionOf(ctx, id);
  const facilitates = row.facilitator === actor && ctx.can(PERFORMANCE_CALIBRATE);
  if (!facilitates && (!ctx.can(PERFORMANCE_PARTICIPATE) || row.state !== 'open' || !row.participants.includes(actor))) throw notFound('performance_calibration_session');
  const entries = await boardRows(ctx, row, facilitates, actor);
  if (entries.length === 0) throw notFound('performance_calibration_session');
  const template = await findTemplateVersion(ctx, (await findCycle(ctx, row.cycleId)).templateVersionId);
  const labels = template.ratingScaleId ? (await findScale(ctx, template.ratingScaleId)).labels : [];
  const potentialLabels = entries.some(entry => entry.talent) && template.definition.potentialScaleId ? (await potentialScaleOf(ctx, template.definition.potentialScaleId)).labels : [];
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(entries.map(entry => entry.review!.personId).concat(facilitates ? [row.facilitator, ...row.participants] : []))], purpose: 'everyday' });
  const reviews = entries.map(({ review, basic, talent }) => ({
    id: review!.id, unitId: review!.unitId, jobId: review!.jobId, displayName: names.get(review!.personId) ?? '',
    state: review!.state, flags: review!.flags, ...basic!,
    sections: template.definition.sections.flatMap(section => basic?.sectionRatings && Object.hasOwn(basic.sectionRatings, section.id)
      ? [{ id: section.id, title: section.title, rating: basic.sectionRatings[section.id] ?? null }]
      : []),
    talent: talent ? { potential: talent.potential, trail: talent.trail } : null,
  }));
  return {
    id: row.id, name: row.name, version: row.version, state: row.state, facilitates, ownReviewExcluded: true,
    notes: entries.find(entry => entry.talent)?.talent?.notes ?? null,
    proposers: facilitates ? [row.facilitator, ...row.participants].map(id => ({ id, name: names.get(id) ?? '' })) : [],
    labels, potentialLabels, reviews, matrixId: template.definition.matrixId ?? null,
    distribution: distribution(labels.map(label => label.code), reviews.map(review => review.overall), row.guideline),
  };
}

export const board = defineQuery('performance.calibrationBoard', (ctx, input: { sessionId: Id }) => sessionBoard(ctx, input.sessionId));

export const calibrationCandidates = defineQuery('performance.calibrationCandidates', async (ctx, input: { cycleId?: Id }) => {
  requirePermission(ctx, PERFORMANCE_CALIBRATE);
  const actor = await linkedPersonOf(ctx);
  if (!actor || !input.cycleId) return [];
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_CALIBRATE, subjectKind: reviewKind, subject: reviewSubject, tables: [performanceReview],
    query: ({ where, select }) => ctx.tx.select({ id: performanceReview.id, personId: performanceReview.personId, state: performanceReview.state, ...select }).from(performanceReview)
      .where(and(where, eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, input.cycleId!),
        eq(performanceReview.ratingOutcome, 'rated'), inArray(performanceReview.state, ['ready', 'calibrating']), sql`${performanceReview.personId} <> ${actor}`,
        sql`not exists (select 1 from ${session} where ${session.organizationId} = ${ctx.organization.id} and ${session.state} = 'open' and ${session.reviewIds} ? ${performanceReview.id}::text)`)),
  });
  const visible = rows.flatMap(row => row.allowedBy.rule === 'grant' && row.personId && row.state ? [{ id: row.id, personId: row.personId, state: row.state }] : []);
  const names = await people(ctx).displayNames(ctx, { personIds: visible.map(row => row.personId), purpose: 'sort' });
  return visible.map(row => ({ id: row.id, state: row.state, displayName: names.get(row.personId) ?? '' })).sort((a, b) => a.displayName.localeCompare(b.displayName));
});

/** No talent field escapes without the row projection naming the appropriate Grant. */
export async function grantedTalent<T>(ctx: OperationContext, condition: SQL, load: (reviewId: Id, conclusionId: Id) => Promise<T>) {
  if (!ctx.can(TALENT_READ)) return [];
  return (await readWithAccess(ctx, {
    capability: TALENT_READ, subjectKind: reviewKind, subject: reviewSubject, tables: [performanceReview], fields: { talent: ['talent'] },
    query: async ({ where, select }) => {
      const rows = await ctx.tx.select({ id: performanceReview.id, conclusionId: performanceReview.conclusionId, ...select }).from(performanceReview)
        .where(and(where, condition, eq(performanceReview.organizationId, ctx.organization.id)));
      return Promise.all(rows.flatMap(({ conclusionId, ...row }) => conclusionId ? [load(row.id, conclusionId).then(talent => ({ ...row, talent }))] : []));
    },
  })).flatMap(row => row.allowedBy.rule === 'grant' && row.talent !== undefined ? [row.talent] : []);
}

export const matrix = defineQuery('performance.talentMatrix', async (ctx, input: { sessionId?: Id; cycleId?: Id; personId?: Id; unitId?: Id }) => {
  if (input.sessionId) {
    const value = await sessionBoard(ctx, input.sessionId);
    if (!value.matrixId || !value.reviews.some(row => row.talent)) return [];
    const definition = await matrixOf(ctx, value.matrixId);
    return [{ id: definition.id, name: definition.name, definition: definition.definition,
      entries: value.reviews.flatMap(row => row.talent && (!input.unitId || row.unitId === input.unitId)
        ? [{ reviewId: row.id, name: row.displayName, placement: place(definition.definition, row.overall, row.talent.potential), stale: false }]
        : []) }];
  }
  requirePermission(ctx, TALENT_READ);
  requirePermission(ctx, PERFORMANCE_VIEW);
  const rows = await grantedTalent(ctx, and(eq(performanceReview.state, 'released'), input.cycleId ? eq(performanceReview.cycleId, input.cycleId) : undefined,
    input.personId ? eq(performanceReview.personId, input.personId) : undefined, input.unitId ? eq(performanceReview.unitId, input.unitId) : undefined)!, async (reviewId) => {
    const [value] = await ctx.tx.select({ placement, personId: performanceReview.personId }).from(performanceReview)
      .innerJoin(placement, and(eq(placement.organizationId, performanceReview.organizationId), eq(placement.resultVersionId, performanceReview.resultVersionId)))
      .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.id, reviewId)));
    return value ? { ...value, reviewId } : null;
  });
  const placed = rows.flatMap(row => row ? [row] : []);
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(placed.map(row => row.personId))], purpose: 'everyday' });
  const on = today(ctx.clock, TimeZone.utc);
  return Promise.all([...new Set(placed.map(row => row.placement.matrixId))].map(async (id) => {
    const definition = await matrixOf(ctx, id);
    return { id, name: definition.name, definition: definition.definition, entries: placed.filter(row => row.placement.matrixId === id).map(row => ({
      reviewId: row.reviewId, name: names.get(row.personId) ?? '', placement: row.placement.placement, stale: isStale(row.placement.asOf, on),
    })) };
  }));
});
