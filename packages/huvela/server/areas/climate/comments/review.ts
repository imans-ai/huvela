import { and, eq } from 'drizzle-orm';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { TOTAL_VIEW, readRelease, reviewableTexts, surveyTextsExpireAt } from '../../../kernel/questionnaire';
import { SUGGESTION_TOPIC } from '../rounds/listening-content';
import { Instant } from '../../../kernel/time';
import { SHIPPED_THEMES } from '../surveys/bank-shipped';
import { itemIdOf } from '../surveys/domain/content';
import { type LocalizedText, refuse, requirePermission } from '../surveys/kinds';
import { climateSurveyRevision } from '../surveys/schema';
import { CLIMATE_RESULTS_READ } from '../results/kinds';
import { readerOf } from '../results/reads';
import { hasRelease, loadRelease } from '../results/release';
import { roundKind } from '../rounds/kinds';
import { type RoundRow, findRound } from '../rounds/rounds';
import { COMMENT_REVIEW, denied, reviewerOf } from './policy';
import { climateEthics } from './ports';
import { DECISIONS, REASONS, climateCommentReview } from './schema';

type Decision = (typeof DECISIONS)[number];
type Reason = (typeof REASONS)[number];
type Row = typeof climateCommentReview.$inferSelect;
type Ref = { roundId: Id; ref: Id };
type Original = { ref: Id; item: string; text: string };

const subjectOf = (id: Id) => ({ kind: roundKind, id });
const reviewFilter = (ctx: OperationContext, roundId: Id) => and(eq(climateCommentReview.organizationId, ctx.organization.id), eq(climateCommentReview.roundId, roundId));

function expired(ctx: OperationContext, round: RoundRow) {
  return round.closedAt === null || Instant.compare(ctx.clock.now(), surveyTextsExpireAt(round.closedAt)) >= 0;
}

async function questionsOf(ctx: OperationContext, round: RoundRow) {
  const [row] = await ctx.tx.select({ content: climateSurveyRevision.content }).from(climateSurveyRevision).where(and(
    eq(climateSurveyRevision.organizationId, ctx.organization.id), eq(climateSurveyRevision.surveyId, round.surveyId), eq(climateSurveyRevision.number, round.surveyRevision),
  ));
  return (row?.content.elements ?? []).flatMap(element => element.kind === 'open' ? [{ item: itemIdOf(element), label: element.text }] : []);
}

async function originalsOf(ctx: OperationContext, round: RoundRow): Promise<Original[]> {
  if (expired(ctx, round) || !round.collectionId || round.state !== 'released') return [];
  const collectionId = round.collectionId;
  const release = await readRelease(ctx, { collectionId, view: TOTAL_VIEW });
  const byItem = await Promise.all(release.texts.filter(entry => entry.available).map(async ({ item }) =>
    (await reviewableTexts(ctx, { collectionId, item })).map(entry => ({ ...entry, item }))));
  return byItem.flat();
}

async function reviewRound(ctx: OperationContext, roundId: Id, lock = false) {
  requirePermission(ctx, COMMENT_REVIEW);
  const round = await findRound(ctx, roundId, { lock });
  if (!hasRelease(round) && !(round.suggestionMonth && (round.state === 'released' || round.state === 'insufficient'))) {
    throw refuse('domain_rule_violated', 'comment_round_not_released');
  }
  const cohort = await reviewerOf(ctx, round);
  return { round, cohort };
}

export interface ReviewCommentItem {
  readonly ref: Id;
  readonly item: string;
  readonly original: string | null;
  readonly status: Decision | 'pending';
  readonly rendition: string | null;
  readonly reason: Reason | null;
  readonly themes: readonly string[];
  readonly tags: readonly string[];
  readonly risk: boolean;
  readonly forwarded: boolean;
  readonly version: number;
}

export interface CommentQueue {
  readonly topics?: readonly { readonly value: string; readonly percent: number }[];
  readonly questions: readonly { item: string; label: LocalizedText }[];
  readonly items: readonly ReviewCommentItem[];
  readonly withheld: number;
  readonly originalsExpired: boolean;
  readonly themeOptions: readonly string[];
}

function queueItem(ref: Id, item: string, text: string | null, row?: Row): ReviewCommentItem {
  return {
    ref, item, original: text, status: row?.status ?? 'pending', rendition: row?.rendition ?? null,
    reason: row?.reason ?? null, themes: row?.themes ?? [], tags: row?.tags ?? [], risk: row?.risk ?? false,
    forwarded: row?.forwarded ?? false, version: row?.version ?? 0,
  };
}

export const commentsToReview = defineQuery('climate.commentsToReview', async (ctx, input: { roundId: Id }): Promise<CommentQueue> => {
  const { round } = await reviewRound(ctx, input.roundId);
  const rows = await ctx.tx.select().from(climateCommentReview).where(reviewFilter(ctx, round.id));
  const existing = new Map(rows.map(row => [row.ref, row]));
  const originals = await originalsOf(ctx, round);
  const items = originals.map(({ ref, item, text }) => queueItem(ref, item, text, existing.get(ref)));
  const live = new Set(originals.map(entry => entry.ref));
  const retained = rows.filter(row => !live.has(row.ref)).sort((a, b) => a.ref.localeCompare(b.ref));
  items.push(...retained.map(row => queueItem(row.ref, row.item, null, row)));
  const topics = round.suggestionMonth && round.collectionId
    ? (await readRelease(ctx, { collectionId: round.collectionId, view: TOTAL_VIEW })).cells[0]?.items[SUGGESTION_TOPIC]
    : undefined;
  if (items.length || topics?.decision === 'shown') await logRead(ctx, round.id, 'climate.comment_reviewer');
  return { items, questions: await questionsOf(ctx, round), withheld: rows.filter(row => row.status === 'withheld').length,
    originalsExpired: expired(ctx, round), themeOptions: SHIPPED_THEMES,
    ...(round.suggestionMonth ? { topics: topics?.decision === 'shown' ? topics.distribution : [] } : {}) };
});

async function logRead(ctx: OperationContext, id: Id, rule: string) {
  await writeAccessLog(ctx, { allowedBy: { rule }, access: 'read', dataClasses: ['employment'], subjects: { kind: roundKind, ids: [id] }, reason: 'Climate comment access' });
}

async function targetOf(ctx: CommandContext, input: Ref) {
  const { round, cohort } = await reviewRound(ctx, input.roundId, true);
  const [row] = await ctx.tx.select().from(climateCommentReview).where(and(reviewFilter(ctx, round.id), eq(climateCommentReview.ref, input.ref)));
  ctx.expectVersion(row?.version ?? 0);
  const original = (await originalsOf(ctx, round)).find(entry => entry.ref === input.ref);
  const item = original?.item ?? row?.item;
  if (item === undefined) throw new HuvelaError('not_found', { params: { subject: 'climate_comment' } });
  return { round, cohort, row, original, item };
}

async function save(ctx: CommandContext, input: Ref, target: Awaited<ReturnType<typeof targetOf>>, patch: Partial<Pick<Row, 'status' | 'rendition' | 'reason' | 'themes' | 'tags' | 'risk' | 'forwarded'>>, action: string) {
  const values = { ...patch, version: (target.row?.version ?? 0) + 1 };
  const [row] = target.row
    ? await ctx.tx.update(climateCommentReview).set(values).where(eq(climateCommentReview.id, target.row.id)).returning()
    : await ctx.tx.insert(climateCommentReview).values({ organizationId: ctx.organization.id, roundId: target.round.id, ref: input.ref, item: target.item, ...values }).returning();
  await recordAuditEvent(ctx, {
    action,
    subject: subjectOf(target.round.id),
    reason: patch.reason ?? undefined,
    changes: [{ table: climateCommentReview, id: row!.id, fields: [
      ...(patch.status ? [{ column: climateCommentReview.status, from: target.row?.status ?? null, to: patch.status }, climateCommentReview.rendition] : []),
      ...(patch.tags ? [climateCommentReview.themes, climateCommentReview.tags] : []),
      ...(patch.risk !== undefined ? [climateCommentReview.risk] : []),
      ...(patch.forwarded ? [climateCommentReview.forwarded] : []),
    ] }],
  });
  return { version: values.version };
}

/** Redaction can only replace nonempty ranges with markers, preserving all other text verbatim. */
function isRedaction(original: string, rendition: string): boolean {
  const [prefix, ...rest] = rendition.split('[…]');
  const suffix = rest.pop();
  if (prefix === undefined || suffix === undefined || !original.startsWith(prefix) || !original.endsWith(suffix)) return false;
  const end = original.length - suffix.length;
  let at = prefix.length;
  for (const part of rest) {
    const found = original.indexOf(part, at + 1);
    if (found < 0 || found + part.length >= end) return false;
    at = found + part.length;
  }
  return at < end;
}

export const reviewComment = defineCommand('climate.reviewComment', async (ctx, input: Ref & { status: Decision; rendition?: string | null; reason?: Reason | null; risk?: boolean }) => {
  const target = await targetOf(ctx, input);
  const { status } = input;
  if (!DECISIONS.includes(status)) throw refuse('invalid_input', 'comment_decision', ['status']);
  if (target.row?.status === 'withheld' && status !== 'withheld') throw refuse('domain_rule_violated', 'comment_withheld');
  if (status === 'withheld') {
    if (!input.reason || !REASONS.includes(input.reason)) throw refuse('invalid_input', 'comment_reason', ['reason']);
    return save(ctx, input, target, { status, rendition: null, reason: input.reason, risk: input.risk }, 'climate.comment.reviewed');
  }
  if (!target.original) throw refuse('domain_rule_violated', 'comment_original_expired');
  if (status === 'released' && target.row?.status === 'redacted') throw refuse('domain_rule_violated', 'comment_redaction_cannot_be_undone');
  const rendition = status === 'released' ? target.original.text : input.rendition;
  if (!rendition || rendition.length > 3000 || (status === 'redacted' && !isRedaction(target.original.text, rendition))) {
    throw refuse('invalid_input', 'comment_redaction', ['rendition']);
  }
  if (status === 'redacted' && target.row?.status === 'redacted' && target.row.rendition !== rendition
    && (!target.row.rendition || !isRedaction(target.row.rendition, rendition))) {
    throw refuse('domain_rule_violated', 'comment_redaction_cannot_be_undone');
  }
  return save(ctx, input, target, { status, rendition, reason: null, risk: input.risk }, 'climate.comment.reviewed');
});

export const tagComment = defineCommand('climate.tagComment', async (ctx, input: Ref & { themes: readonly string[]; tags: readonly string[]; risk?: boolean }) => {
  const target = await targetOf(ctx, input);
  if (input.themes.length > SHIPPED_THEMES.length || input.themes.some(theme => !(SHIPPED_THEMES as readonly string[]).includes(theme))) {
    throw refuse('invalid_input', 'comment_theme', ['themes']);
  }
  const tags = input.tags.map(tag => tag.trim());
  if (tags.length > 10 || tags.some(tag => tag.length === 0 || tag.length > 60)) throw refuse('invalid_input', 'comment_tags', ['tags']);
  return save(ctx, input, target, { themes: [...new Set(input.themes)].sort(), tags: [...new Set(tags)].sort(), risk: input.risk }, 'climate.comment.tagged');
});

export type CommentForwardResult = { state: 'forwarded' } | { state: 'channel'; address: string | null };

export const forwardComment = defineCommand('climate.forwardComment', async (ctx, input: Ref): Promise<CommentForwardResult> => {
  const target = await targetOf(ctx, input);
  const port = climateEthics();
  const legalEntityId = target.cohort[0]?.legalEntityId;
  const channel = port && legalEntityId ? await port.channel(ctx, { legalEntityId }) : null;
  if (target.row?.forwarded || !port?.refer || !channel?.receiving) {
    await recordAuditEvent(ctx, { action: 'climate.comment.forward_checked', subject: subjectOf(target.round.id) });
    return target.row?.forwarded ? { state: 'forwarded' } : { state: 'channel', address: channel?.address ?? null };
  }
  if (!target.original) throw refuse('domain_rule_violated', 'comment_original_expired');
  await port.refer(ctx, { source: { area: 'climate' }, text: target.original.text, shareReporter: false });
  await save(ctx, input, target, { forwarded: true, risk: true }, 'climate.comment.forwarded');
  return { state: 'forwarded' };
});

export const releasedComments = defineQuery('climate.releasedComments', async (ctx, input: { roundId: Id }) => {
  requirePermission(ctx, CLIMATE_RESULTS_READ);
  const round = await findRound(ctx, input.roundId);
  if (!hasRelease(round)) throw refuse('domain_rule_violated', 'comment_round_not_released');
  const { lens } = await readerOf(ctx, await loadRelease(ctx, round));
  if (!lens.whole) throw denied();
  const rows = await ctx.tx.select().from(climateCommentReview).where(reviewFilter(ctx, round.id));
  const visible = rows.filter(row => (row.status === 'released' || row.status === 'redacted') && row.rendition !== null);
  const themes = new Map<string, number>();
  for (const row of visible) for (const theme of row.themes) themes.set(theme, (themes.get(theme) ?? 0) + 1);
  if (visible.length) await logRead(ctx, round.id, 'climate.released_comments');
  return {
    questions: await questionsOf(ctx, round),
    items: visible.sort((a, b) => a.ref.localeCompare(b.ref)).map(row => ({ ref: row.ref, item: row.item, text: row.rendition! })),
    withheld: rows.filter(row => row.status === 'withheld').length,
    themes: [...themes].filter(([, count]) => count >= 3).sort(([a], [b]) => a.localeCompare(b)).map(([theme, count]) => ({ theme, count })),
  };
});
