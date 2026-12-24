/**
 * Surveys: designed from the Question Bank and the templates, published as immutable revisions,
 * archived.
 *
 * - `saveSurveyDraft(ctx, { surveyId?, kind?, template?, content })` creates a Survey (from a
 *   template when `template` is given and no content) or saves its working copy; the kind is fixed
 *   once created. Saving a published Survey opens a revision that changes nothing for its Rounds
 *   until it is published. Send `If-Match` with the version last read.
 * - `publishSurvey(ctx, { surveyId })` checks every rule (locales, limits, eNPS, open questions,
 *   the items a kind may write itself), publishes the next questionnaire version of the Survey's
 *   key with the items it no longer asks kept hidden, and records the revision with its minutes.
 *   Publishing an unchanged copy is refused.
 * - `archiveSurvey(ctx, { surveyId })`: no new Round; refused while one is scheduled or open.
 * - Reads: `surveys(ctx, {})` (the list) and `survey(ctx, { surveyId })` (the editor's).
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { publishQuestionnaire } from '../../../kernel/questionnaire';
import { climateRound, climateSeries } from '../rounds/schema';
import { AGREEMENT_LABELS } from './bank-shipped';
import { bankByKey } from './bank';
import {
  type ContentIssue, type EngineDefinition, type SurveyContent, type SurveyKind, engineDefinition, estimatedMinutes, publishIssues, shapeIssues,
} from './domain/content';
import { CLIMATE_MANAGE, CLIMATE_VIEW, actorLabel, notFound, refuse, refuseAll, requirePermission, surveyKind } from './kinds';
import { type SurveyState, climateSurvey, climateSurveyRevision } from './schema';
import { SHIPPED_TEMPLATES, type TemplateKey } from './templates';

type SurveyRow = typeof climateSurvey.$inferSelect;

export interface SurveyRevisionView {
  readonly number: number;
  readonly minutes: number;
  readonly publishedAt: Instant;
}

export interface SurveyView {
  readonly id: Id;
  readonly kind: SurveyKind;
  readonly state: SurveyState;
  readonly template: string | null;
  readonly suggestionBox: boolean;
  readonly content: SurveyContent;
  /** Estimated minutes of the working copy. */
  readonly minutes: number;
  /** The working copy differs from the latest revision (or nothing was published yet). */
  readonly changed: boolean;
  readonly latest: SurveyRevisionView | null;
  /** What keeps the working copy from being published now; empty when it may be. */
  readonly issues: readonly ContentIssue[];
  readonly version: number;
}

export interface SurveyListItem {
  readonly id: Id;
  readonly kind: SurveyKind;
  readonly state: SurveyState;
  readonly title: SurveyContent['title'];
  readonly minutes: number;
  readonly latestRevision: number | null;
  readonly changed: boolean;
}

/** The questionnaire key of a Survey: `climate.survey_<id>`. */
export const questionnaireKeyOf = (surveyId: Id) => `climate.survey_${surveyId.replaceAll('-', '')}`;

async function isSuggestionBox(ctx: OperationContext, surveyId: Id): Promise<boolean> {
  const [box] = await ctx.tx.select({ id: climateSeries.id }).from(climateSeries).where(and(
    eq(climateSeries.organizationId, ctx.organization.id), eq(climateSeries.surveyId, surveyId), eq(climateSeries.kind, 'open_channel'),
  ));
  return Boolean(box);
}

export async function assertEditableSurvey(ctx: OperationContext, surveyId: Id): Promise<void> {
  if (await isSuggestionBox(ctx, surveyId)) throw refuse('domain_rule_violated', 'open_channel_fixed');
}

export async function findSurvey(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<SurveyRow> {
  const query = ctx.tx.select().from(climateSurvey).where(and(eq(climateSurvey.organizationId, ctx.organization.id), eq(climateSurvey.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('climate_survey');
  return row;
}

export async function latestRevision(ctx: OperationContext, surveyId: Id) {
  const [row] = await ctx.tx.select().from(climateSurveyRevision)
    .where(and(eq(climateSurveyRevision.organizationId, ctx.organization.id), eq(climateSurveyRevision.surveyId, surveyId)))
    .orderBy(desc(climateSurveyRevision.number))
    .limit(1);
  return row ?? null;
}

async function viewOf(ctx: OperationContext, row: SurveyRow): Promise<SurveyView> {
  const latest = await latestRevision(ctx, row.id);
  const bank = await bankByKey(ctx);
  return {
    id: row.id,
    kind: row.kind,
    state: row.state,
    template: row.template,
    suggestionBox: await isSuggestionBox(ctx, row.id),
    content: row.content,
    minutes: estimatedMinutes(row.content.elements),
    changed: row.changed,
    latest: latest ? { number: latest.number, minutes: latest.minutes, publishedAt: latest.publishedAt } : null,
    issues: publishIssues(row.kind, row.content, bank),
    version: row.version,
  };
}

export interface SaveSurveyDraftInput {
  readonly surveyId?: Id | null;
  readonly kind?: SurveyKind | null;
  readonly template?: TemplateKey | null;
  readonly content?: SurveyContent | null;
}

export const saveSurveyDraft = defineCommand('climate.saveSurveyDraft', async (ctx, input: SaveSurveyDraftInput): Promise<SurveyView> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const bank = await bankByKey(ctx);
  const now = ctx.clock.now();
  const by = actorLabel(ctx);
  if (input.surveyId) {
    const current = await findSurvey(ctx, input.surveyId, { lock: true });
    await assertEditableSurvey(ctx, current.id);
    ctx.expectVersion(current.version);
    if (current.state === 'archived') throw refuse('domain_rule_violated', 'survey_archived');
    if (input.kind && input.kind !== current.kind) throw refuse('domain_rule_violated', 'kind_fixed', ['kind']);
    if (!input.content) throw refuse('invalid_input', 'content_required', ['content']);
    const issues = shapeIssues(input.content, bank);
    if (issues.length > 0) throw refuseAll('survey_invalid', issues);
    const [row] = await ctx.tx.update(climateSurvey)
      .set({ content: input.content, changed: true, savedAt: now, savedBy: by, version: current.version + 1 })
      .where(eq(climateSurvey.id, current.id))
      .returning();
    await recordAuditEvent(ctx, {
      action: 'climate.survey.saved',
      subject: { kind: surveyKind, id: current.id },
      changes: [{ table: climateSurvey, id: current.id, fields: [climateSurvey.content] }],
    });
    return viewOf(ctx, row!);
  }
  const template = input.template ? SHIPPED_TEMPLATES.find(item => item.key === input.template) : null;
  if (input.template && !template) throw refuse('invalid_input', 'template_unknown', ['template']);
  const kind = input.kind ?? template?.kind;
  if (!kind) throw refuse('invalid_input', 'kind_required', ['kind']);
  const content = input.content ?? template?.content;
  if (!content) throw refuse('invalid_input', 'content_required', ['content']);
  const issues = shapeIssues(content, bank);
  if (issues.length > 0) throw refuseAll('survey_invalid', issues);
  const [row] = await ctx.tx.insert(climateSurvey).values({
    organizationId: ctx.organization.id,
    kind,
    content,
    template: template?.key ?? null,
    savedAt: now,
    savedBy: by,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'climate.survey.created',
    subject: { kind: surveyKind, id: row!.id },
    changes: [{ table: climateSurvey, id: row!.id, fields: [{ column: climateSurvey.kind, to: kind }] }],
  });
  return viewOf(ctx, row!);
});

export const publishSurvey = defineCommand('climate.publishSurvey', async (ctx, input: { surveyId: Id }): Promise<SurveyView> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const current = await findSurvey(ctx, input.surveyId, { lock: true });
  ctx.expectVersion(current.version);
  if (current.state === 'archived') throw refuse('domain_rule_violated', 'survey_archived');
  if (!current.changed) throw refuse('domain_rule_violated', 'nothing_to_publish');
  const bank = await bankByKey(ctx);
  const issues = publishIssues(current.kind, current.content, bank);
  if (issues.length > 0) throw refuseAll('survey_not_publishable', issues);
  const previous = await latestRevision(ctx, current.id);
  const definition: EngineDefinition = engineDefinition({
    key: questionnaireKeyOf(current.id),
    content: current.content,
    bank,
    agreement: AGREEMENT_LABELS,
    previous: previous?.questionnaire ?? null,
  });
  const published = await publishQuestionnaire(ctx, { definition });
  const number = (previous?.number ?? 0) + 1;
  const now = ctx.clock.now();
  const [revision] = await ctx.tx.insert(climateSurveyRevision).values({
    organizationId: ctx.organization.id,
    surveyId: current.id,
    number,
    content: current.content,
    questionnaire: definition,
    questionnaireVersionId: published.versionId,
    minutes: estimatedMinutes(current.content.elements),
    publishedAt: now,
    publishedBy: actorLabel(ctx),
  }).returning({ id: climateSurveyRevision.id });
  const [row] = await ctx.tx.update(climateSurvey)
    .set({ state: 'published', publishedRevision: number, changed: false, version: current.version + 1 })
    .where(eq(climateSurvey.id, current.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'climate.survey.published',
    subject: { kind: surveyKind, id: current.id },
    changes: [
      { table: climateSurvey, id: current.id, fields: [{ column: climateSurvey.state, from: current.state, to: 'published' }, { column: climateSurvey.publishedRevision, to: number }] },
      { table: climateSurveyRevision, id: revision!.id, fields: [{ column: climateSurveyRevision.number, to: number }] },
    ],
  });
  return viewOf(ctx, row!);
});

/** Rounds of these Surveys that are scheduled or open. */
async function activeRounds(ctx: OperationContext, surveyIds: readonly Id[]): Promise<number> {
  if (surveyIds.length === 0) return 0;
  const rows = await ctx.tx.select({ id: climateRound.id }).from(climateRound)
    .where(and(eq(climateRound.organizationId, ctx.organization.id), inArray(climateRound.surveyId, [...surveyIds]), inArray(climateRound.state, ['scheduled', 'open'])));
  return rows.length;
}

export const archiveSurvey = defineCommand('climate.archiveSurvey', async (ctx: CommandContext, input: { surveyId: Id }): Promise<SurveyView> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  const current = await findSurvey(ctx, input.surveyId, { lock: true });
  await assertEditableSurvey(ctx, current.id);
  ctx.expectVersion(current.version);
  if (current.state === 'archived') throw refuse('domain_rule_violated', 'survey_archived');
  if (await activeRounds(ctx, [current.id]) > 0) throw refuse('domain_rule_violated', 'survey_has_active_round');
  const [row] = await ctx.tx.update(climateSurvey)
    .set({ state: 'archived', version: current.version + 1 })
    .where(eq(climateSurvey.id, current.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'climate.survey.archived',
    subject: { kind: surveyKind, id: current.id },
    changes: [{ table: climateSurvey, id: current.id, fields: [{ column: climateSurvey.state, from: current.state, to: 'archived' }] }],
  });
  return viewOf(ctx, row!);
});

export const surveys = defineQuery('climate.surveys', async (ctx, _input: Record<string, never>): Promise<readonly SurveyListItem[]> => {
  requirePermission(ctx, CLIMATE_VIEW);
  const rows = await ctx.tx.select().from(climateSurvey).where(eq(climateSurvey.organizationId, ctx.organization.id)).orderBy(desc(climateSurvey.savedAt));
  return rows.map(row => ({
    id: row.id,
    kind: row.kind,
    state: row.state,
    title: row.content.title,
    minutes: estimatedMinutes(row.content.elements),
    latestRevision: row.publishedRevision,
    changed: row.changed,
  }));
});

export const survey = defineQuery('climate.survey', async (ctx, input: { surveyId: Id }): Promise<SurveyView> => {
  requirePermission(ctx, CLIMATE_VIEW);
  return viewOf(ctx, await findSurvey(ctx, input.surveyId));
});
