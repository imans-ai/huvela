/**
 * The `survey` protocol's storage and its one Release (ADR 0130, ADR 0171):
 *
 * - `sealAnswers` writes a submission to the sealed buffer: a random id, the coarsened group
 *   values and the answer rows, and nothing else (no Person, Host User, admission or time).
 * - `releaseSurvey` runs when the collection closes, in the closing transaction: it computes the
 *   Release from the buffer and the frozen plan (`domain/release.ts`), stores it with the
 *   algorithm and a digest of its input, writes the kept comments in shuffled order with no key to
 *   anything, and deletes the buffer. A Release already stored is returned as it is. A survey left
 *   open for 24 months is closed by the engine's due work as `insufficient` and its buffer is
 *   disposed unread.
 * - `readRelease` and `reviewableTexts` are the only reads of a survey's results.
 */
import { createHash } from 'node:crypto';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent, underDisposal } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineQuery } from '../http';
import { Id, randomId } from '../ids';
import { Duration } from '../quantities';
import { type WorkHandler, cancel, defineWorkKind, schedule } from '../scheduler';
import { Instant, LocalDate, TimeZone } from '../time';
import type { AnswerRow } from './domain/definition';
import { TOTAL_VIEW } from './domain/plan';
import { type ComputedRelease, type ReleaseDocument, type ReleasedCell, type SealedRow, computeRelease, expiredRelease } from './domain/release';
import { collectionKind } from './kinds';
import {
  type GroupValues, collection, participation, questionnaireBuffer, questionnaireRelease, questionnaireText,
} from './schema';
import { loadVersion } from './versions';
import { findCollection } from './collections';

/** A window owner may decide whether to extend, without reading a count or any answers. */
export async function surveyMeetsMinimum(ctx: CommandContext, collectionId: Id): Promise<boolean> {
  const target = await findCollection(ctx, collectionId, { lock: 'update' });
  if (target.protocol !== 'survey' || target.state !== 'open') throw new TypeError('An open survey is required');
  const rows = await ctx.tx.select({ id: questionnaireBuffer.id }).from(questionnaireBuffer)
    .where(and(eq(questionnaireBuffer.organizationId, ctx.organization.id), eq(questionnaireBuffer.collectionId, collectionId)))
    .limit(target.minGroupSize);
  return rows.length === target.minGroupSize;
}

/** Months a survey may stay open before its buffer is disposed unread. */
export const SURVEY_MAX_OPEN_MONTHS = 24;
export const surveyTextsExpireAt = (closedAt: Instant) => Instant.plus(closedAt, Duration.hours(180 * 24));

/** The disposal of a survey still open 24 months after it opened, keyed by the collection. */
export const disposeOpenSurvey = defineWorkKind('questionnaire.disposeOpenSurvey', z.object({ collectionId: Id.schema }));

type CollectionRow = typeof collection.$inferSelect;

const disposalKey = (collectionId: Id) => `survey:${collectionId}`;

/** The first instant of the day `instant` falls on (UTC): every buffer row of a collection carries it. */
const dayOf = (instant: Instant) => Instant.parse(`${instant.slice(0, 10)}T00:00:00.000Z`);

/** Schedules the disposal of a survey opening now, should it still be open 24 months later. */
export async function scheduleSurveyDisposal(ctx: CommandContext, target: CollectionRow): Promise<void> {
  const opened = Instant.inZone(ctx.clock.now(), TimeZone.utc).date;
  await schedule(ctx, disposeOpenSurvey, {
    subject: { kind: collectionKind, id: target.id },
    key: disposalKey(target.id),
    due: Instant.startOfDay(LocalDate.addMonths(opened, SURVEY_MAX_OPEN_MONTHS), TimeZone.utc),
    payload: { collectionId: target.id },
  });
}

/** Writes one submission to a survey's sealed buffer. Nothing returned names the row. */
export async function sealAnswers(ctx: CommandContext, target: CollectionRow, group: GroupValues, rows: readonly AnswerRow[]): Promise<void> {
  await ctx.tx.insert(questionnaireBuffer).values({
    id: randomId(),
    organizationId: ctx.organization.id,
    collectionId: target.id,
    groupValues: group,
    answers: [...rows],
    createdAt: dayOf(target.createdAt),
  });
}

/** A JSON value with its object keys sorted, so that equal inputs print the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
}

/** SHA-256 of what a Release was computed from: the same answers give the same digest, whatever their random ids. */
function digestOf(input: { versionId: Id; minimum: number; admitted: number; plan: unknown; rows: readonly SealedRow[]; expired: boolean }): string {
  const rows = input.rows.map(row => JSON.stringify(canonical({ group: row.group, answers: row.answers }))).sort();
  const document = canonical({ versionId: input.versionId, minimum: input.minimum, admitted: input.admitted, plan: input.plan, rows, expired: input.expired });
  return createHash('sha256').update(JSON.stringify(document)).digest('hex');
}

/** Random order: each text takes a random id and they are written in the order of their ids. */
function shuffled<T>(entries: readonly T[]): { id: Id; entry: T }[] {
  return entries.map(entry => ({ id: randomId(), entry })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Computes and stores the Release of a survey that is closing (`expired`: disposed after 24
 * months, released as `insufficient` without reading the buffer), writes its kept comments and
 * deletes its buffer, in the caller's transaction. Returns the stored Release's id and document;
 * when a Release is already stored, that one, unchanged.
 */
export async function releaseSurvey(ctx: CommandContext, target: CollectionRow, options: { expired?: boolean } = {}): Promise<{ id: Id; document: ReleaseDocument }> {
  const organizationId = ctx.organization.id;
  const [existing] = await ctx.tx.select({ id: questionnaireRelease.id, document: questionnaireRelease.document }).from(questionnaireRelease)
    .where(and(eq(questionnaireRelease.organizationId, organizationId), eq(questionnaireRelease.collectionId, target.id)));
  if (existing) return existing;
  const plan = target.releasePlan;
  if (target.protocol !== 'survey' || plan === null) throw new TypeError('Only a survey collection has a Release');
  const version = await loadVersion(ctx, target.versionId);
  const expired = options.expired === true;
  const buffered: { id: Id; group: GroupValues; answers: readonly AnswerRow[] }[] = expired
    ? []
    : await ctx.tx.select({ id: questionnaireBuffer.id, group: questionnaireBuffer.groupValues, answers: questionnaireBuffer.answers })
        .from(questionnaireBuffer)
        .where(and(eq(questionnaireBuffer.organizationId, organizationId), eq(questionnaireBuffer.collectionId, target.id)))
        .orderBy(asc(questionnaireBuffer.id));
  const [counted] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(participation)
    .where(and(eq(participation.organizationId, organizationId), eq(participation.collectionId, target.id), ne(participation.state, 'withdrawn')));
  const admitted = counted?.count ?? 0;
  const rows: SealedRow[] = buffered.map(row => ({ id: row.id, group: row.group, answers: row.answers }));
  const computed: ComputedRelease = expired
    ? { document: expiredRelease(version.definition, plan), texts: [] }
    : computeRelease({ definition: version.definition, plan, minimum: target.minGroupSize, admitted, rows });
  const [stored] = await ctx.tx.insert(questionnaireRelease).values({
    organizationId,
    collectionId: target.id,
    outcome: computed.document.outcome,
    algorithm: `${computed.document.algorithm}+${computed.document.disclosure}`,
    digest: digestOf({ versionId: version.id, minimum: target.minGroupSize, admitted, plan, rows, expired }),
    document: computed.document,
  }).returning({ id: questionnaireRelease.id });
  const texts = shuffled(computed.texts);
  if (texts.length > 0) {
    await ctx.tx.insert(questionnaireText).values(texts.map(({ id, entry }) => ({ id, organizationId, collectionId: target.id, item: entry.item, text: entry.text })));
  }
  await ctx.tx.delete(questionnaireBuffer).where(and(eq(questionnaireBuffer.organizationId, organizationId), eq(questionnaireBuffer.collectionId, target.id)));
  await cancel(ctx, disposeOpenSurvey, { key: disposalKey(target.id) });
  return { id: stored!.id, document: computed.document };
}

/** Closes a survey still open 24 months after it opened: its buffer is disposed unread, and it releases nothing. */
export const disposeStaleSurvey: WorkHandler<{ collectionId: Id }> = async (ctx, work) => {
  const [target] = await ctx.tx.select().from(collection)
    .where(and(eq(collection.organizationId, ctx.organization.id), eq(collection.id, work.payload.collectionId)))
    .for('update');
  if (!target || target.state !== 'open' || target.protocol !== 'survey') return;
  const release = await releaseSurvey(ctx, target, { expired: true });
  await ctx.tx.update(collection)
    .set({ state: 'closed', closedAt: ctx.clock.now(), version: sql`${collection.version} + 1` })
    .where(eq(collection.id, target.id));
  await recordAuditEvent(ctx, {
    action: 'questionnaire.collection.expired',
    subject: { kind: collectionKind, id: target.id },
    changes: [
      { table: collection, id: target.id, fields: [{ column: collection.state, from: 'open', to: 'closed' }] },
      { table: questionnaireRelease, id: release.id, fields: [{ column: questionnaireRelease.outcome, to: 'insufficient' }] },
    ],
  });
};

/** The cells of one view of a Release, as an area shows them. */
export interface ReleaseView {
  readonly collectionId: Id;
  /** `total`, or a key of the plan's views. */
  readonly view: string;
  readonly outcome: 'released' | 'insufficient';
  /** The view's own outcome: a view that would hide more than half of its groups is `insufficient` as a whole. */
  readonly viewOutcome: 'released' | 'insufficient';
  /** Why nothing was released, when the Release is `insufficient`. */
  readonly insufficient: ReleaseDocument['insufficient'];
  readonly algorithm: string;
  readonly digest: string;
  readonly releasedAt: Instant;
  /** The view's cells; none when the Release is `insufficient`. */
  readonly cells: readonly ReleasedCell[];
  /** Whether each text item's comments may be reviewed (`reviewableTexts`). */
  readonly texts: ReleaseDocument['texts'];
}

function surveyOnly(): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.questionnaire.errors.survey_only',
    message: 'Only a survey collection has a Release',
  });
}

function afterClose(): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.questionnaire.errors.results_after_close',
    message: 'Results of an anonymous collection are released when it closes',
  });
}

/** A survey collection of this Organization, closed, or a typed refusal. */
async function closedSurvey(ctx: OperationContext, collectionId: Id): Promise<CollectionRow> {
  const [target] = await ctx.tx.select().from(collection)
    .where(and(eq(collection.organizationId, ctx.organization.id), eq(collection.id, collectionId)));
  if (!target) throw new HuvelaError('not_found', { params: { subject: 'questionnaire_collection' } });
  if (target.protocol !== 'survey') throw surveyOnly();
  if (target.state !== 'closed') throw afterClose();
  return target;
}

/**
 * One view of a closed survey's Release (`total`, or a view of its plan): every cell of the view
 * with its decision and what it may show. The same for every reader; the area that opened the
 * survey decides who may read it. Refused before close and outside a survey.
 */
export const readRelease = defineQuery('questionnaire.readRelease', async (ctx, input: { collectionId: Id; view: string }): Promise<ReleaseView> => {
  const target = await closedSurvey(ctx, input.collectionId);
  const [stored] = await ctx.tx.select().from(questionnaireRelease)
    .where(and(eq(questionnaireRelease.organizationId, ctx.organization.id), eq(questionnaireRelease.collectionId, target.id)));
  if (!stored) throw new HuvelaError('not_found', { params: { subject: 'questionnaire_release' } });
  const viewOutcome = stored.document.views[input.view];
  if (viewOutcome === undefined || (input.view !== TOTAL_VIEW && !target.releasePlan?.views.some(view => view.key === input.view))) {
    throw new HuvelaError('not_found', { params: { subject: 'questionnaire_release_view' } });
  }
  return {
    collectionId: target.id,
    view: input.view,
    outcome: stored.outcome,
    viewOutcome,
    insufficient: stored.document.insufficient,
    algorithm: stored.algorithm,
    digest: stored.digest,
    releasedAt: stored.createdAt,
    cells: stored.document.cells.filter(cell => cell.views.includes(input.view)),
    texts: stored.document.texts,
  };
});

/** One kept comment: an opaque reference and its text. */
export interface ReviewableText {
  readonly ref: Id;
  readonly text: string;
}

/**
 * The comments of one text item of a closed survey, alphabetically, each under an opaque
 * reference with no key to its response: only when the item received the plan's comment minimum
 * of non-empty texts and the Release was `released`, else none. Refused before close and outside
 * a survey; the area decides who may review them.
 */
export const reviewableTexts = defineQuery('questionnaire.reviewableTexts', async (ctx, input: { collectionId: Id; item: string }): Promise<ReviewableText[]> => {
  const target = await closedSurvey(ctx, input.collectionId);
  if (!target.closedAt || Instant.compare(ctx.clock.now(), surveyTextsExpireAt(target.closedAt)) >= 0) return [];
  const rows = await ctx.tx.select({ ref: questionnaireText.id, text: questionnaireText.text }).from(questionnaireText)
    .where(and(eq(questionnaireText.organizationId, ctx.organization.id), eq(questionnaireText.collectionId, target.id), eq(questionnaireText.item, input.item)));
  return rows.sort((a, b) => (a.text < b.text ? -1 : a.text > b.text ? 1 : a.ref < b.ref ? -1 : 1));
});

/** Disposes only expired originals; the Release and every other answer stay untouched. */
export async function disposeSurveyTexts(ctx: CommandContext, input: { collectionId: Id }): Promise<void> {
  const target = await closedSurvey(ctx, input.collectionId);
  if (!target.closedAt || Instant.compare(ctx.clock.now(), surveyTextsExpireAt(target.closedAt)) < 0) {
    throw new HuvelaError('domain_rule_violated', { message: 'Survey comment originals have not expired' });
  }
  const deleted = await underDisposal(ctx, async tx => tx.delete(questionnaireText).where(and(
    eq(questionnaireText.organizationId, ctx.organization.id), eq(questionnaireText.collectionId, target.id),
  )).returning({ id: questionnaireText.id }));
  if (deleted.length) await recordAuditEvent(ctx, { action: 'questionnaire.text.disposed', subject: { kind: collectionKind, id: target.id } });
}
