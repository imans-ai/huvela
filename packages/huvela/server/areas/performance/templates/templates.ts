/**
 * Review Templates and Rating Scales (ADR 0100, ADR 0102), under `huvela.performance.configure`.
 * Settings of the Organization, about no Person: the Host Permission is the whole check.
 *
 * - `publishRatingScale`: the next immutable version of a scale family.
 * - `saveTemplateDraft`: creates a template or replaces its draft (send the version last read).
 * - `publishTemplate`: checks the draft in full and freezes it as the next version; a cycle pins
 *   that version at launch and never migrates.
 * - Reads: `ratingScales`, `templates`, `template`, `previewForm` (the form of one Relation, with a
 *   reviewee's competencies when a relationship is named, else a sample line).
 *
 * Hidden: the definition's grammar and its publication rules, version numbering and immutability,
 * form generation and its hash.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import {
  type LocalizedText, PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_VIEW, actorLabel, notFound, ratingScaleKind, refuse, requirePermission, templateKind,
} from './common';
import {
  type FormCompetency, type FormView, type Relation, type TemplateDefinition, hasOverall, parseDefinition, publicationProblems,
} from './domain/definition';
import { type RatingLabel, type RatingLabelInput, rankLabels, ratingLabelSchema, scaleProblems } from './domain/scale';
import { buildForm } from './form';
import { goalsSource } from './goals-source';
import { checkTalentPins } from './talent';
import { type TemplateState, performanceRatingScale, performanceTemplate, performanceTemplateVersion } from './schema';

type ScaleRow = typeof performanceRatingScale.$inferSelect;
type TemplateRow = typeof performanceTemplate.$inferSelect;
type VersionRow = typeof performanceTemplateVersion.$inferSelect;

const FAMILY = /^[a-z][a-z0-9-]{0,39}$/;
const TEMPLATE_CODE = /^[a-z][a-z0-9_-]{0,39}$/;

function checkText(value: unknown, path: readonly (string | number)[], options: { optional?: boolean } = {}): LocalizedText | null {
  if (value === null || value === undefined) {
    if (options.optional) return null;
    throw refuse('invalid_input', 'text_required', path);
  }
  if (typeof value !== 'object' || Array.isArray(value)) throw refuse('invalid_input', 'text_required', path);
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, text]) => typeof text === 'string' && text.trim().length > 0)
    .map(([locale, text]) => [locale, (text as string).trim()] as const);
  if (entries.length === 0) {
    if (options.optional) return null;
    throw refuse('invalid_input', 'text_required', path);
  }
  if (entries.some(([locale, text]) => !/^[a-z]{2}(-[a-z]{2})?$/.test(locale) || text.length > 200)) throw refuse('invalid_input', 'text_invalid', path);
  return Object.fromEntries(entries);
}

// ---------------------------------------------------------------------------------------------
// Rating Scales

export interface RatingScaleView {
  readonly id: Id;
  readonly family: string;
  readonly number: number;
  readonly name: LocalizedText;
  readonly labels: readonly RatingLabel[];
  readonly comparableWithPrevious: boolean;
  readonly latest: boolean;
  readonly publishedAt: Instant;
}

const scaleView = (row: ScaleRow, latest: boolean): RatingScaleView => ({
  id: row.id,
  family: row.family,
  number: row.number,
  name: row.name,
  labels: row.labels,
  comparableWithPrevious: row.comparableWithPrevious,
  latest,
  publishedAt: row.publishedAt,
});

export async function findScale(ctx: OperationContext, id: Id): Promise<ScaleRow> {
  const [row] = await ctx.tx.select().from(performanceRatingScale)
    .where(and(eq(performanceRatingScale.organizationId, ctx.organization.id), eq(performanceRatingScale.id, id)));
  if (!row) throw notFound('performance_rating_scale');
  return row;
}

export interface PublishRatingScaleInput {
  readonly family: string;
  readonly name: LocalizedText;
  /** Lowest first. */
  readonly labels: readonly RatingLabelInput[];
  /** Whether results on it may be compared with the previous version of the family. */
  readonly comparableWithPrevious?: boolean;
  readonly id?: Id;
}

/** Publishes the next version of a Rating Scale family; versions never change. */
export const publishRatingScale = defineCommand('performance.publishRatingScale', async (ctx, input: PublishRatingScaleInput): Promise<RatingScaleView> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  if (typeof input.family !== 'string' || !FAMILY.test(input.family)) throw refuse('invalid_input', 'family_invalid', ['family']);
  const name = checkText(input.name, ['name'])!;
  if (!Array.isArray(input.labels)) throw refuse('invalid_input', 'label_count', ['labels']);
  const labels = input.labels.map((label, index) => {
    const parsed = ratingLabelSchema.safeParse(label);
    if (!parsed.success) throw refuse('invalid_input', 'label_invalid', ['labels', index]);
    return parsed.data;
  });
  const [problem] = scaleProblems(labels);
  if (problem) throw refuse('invalid_input', problem, ['labels']);
  const [last] = await ctx.tx.select({ number: performanceRatingScale.number }).from(performanceRatingScale)
    .where(and(eq(performanceRatingScale.organizationId, ctx.organization.id), eq(performanceRatingScale.family, input.family)))
    .orderBy(desc(performanceRatingScale.number))
    .limit(1);
  const [row] = await ctx.tx.insert(performanceRatingScale).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    family: input.family,
    number: (last?.number ?? 0) + 1,
    name,
    labels: rankLabels(labels),
    comparableWithPrevious: last ? input.comparableWithPrevious ?? false : false,
    publishedAt: ctx.clock.now(),
    publishedBy: actorLabel(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'performance.rating_scale.published',
    subject: { kind: ratingScaleKind, id: row!.id },
    changes: [{ table: performanceRatingScale, id: row!.id, fields: [{ column: performanceRatingScale.number, to: row!.number }, performanceRatingScale.labels] }],
  });
  return scaleView(row!, true);
});

/** Every Rating Scale version, families in order, the latest version first. */
export const ratingScales = defineQuery('performance.ratingScales', async (ctx, _input: Record<string, never>): Promise<RatingScaleView[]> => {
  if (!ctx.can(PERFORMANCE_CONFIGURE) && !ctx.can(PERFORMANCE_VIEW)) requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const rows = await ctx.tx.select().from(performanceRatingScale)
    .where(eq(performanceRatingScale.organizationId, ctx.organization.id))
    .orderBy(asc(performanceRatingScale.family), desc(performanceRatingScale.number));
  const latest = new Map<string, number>();
  for (const row of rows) latest.set(row.family, Math.max(latest.get(row.family) ?? 0, row.number));
  return rows.map(row => scaleView(row, latest.get(row.family) === row.number));
});

/** One Rating Scale version (the labels a Reviewing Manager chooses from). */
export async function ratingScaleOf(ctx: OperationContext, id: Id): Promise<RatingScaleView> {
  return scaleView(await findScale(ctx, id), false);
}

// ---------------------------------------------------------------------------------------------
// Templates

export interface TemplateVersionView {
  readonly id: Id;
  readonly templateId: Id;
  readonly number: number;
  readonly name: LocalizedText;
  readonly description: LocalizedText | null;
  readonly definition: TemplateDefinition;
  /** No overall section: no rating, no computed value. */
  readonly developmentOnly: boolean;
  readonly ratingScale: RatingScaleView | null;
  readonly publishedAt: Instant;
}

export interface TemplateView {
  readonly id: Id;
  readonly code: string;
  readonly state: TemplateState;
  readonly version: number;
  readonly draft: { readonly name: LocalizedText; readonly description: LocalizedText | null; readonly definition: TemplateDefinition };
  /** What keeps the draft from being published; empty when it may be. */
  readonly problems: readonly { readonly path: readonly (string | number)[]; readonly message: string }[];
  /** Whether the draft differs from the version in force. */
  readonly unpublishedChanges: boolean;
  readonly current: TemplateVersionView | null;
  readonly versions: readonly { readonly id: Id; readonly number: number; readonly publishedAt: Instant }[];
}

export async function findTemplate(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<TemplateRow> {
  const query = ctx.tx.select().from(performanceTemplate)
    .where(and(eq(performanceTemplate.organizationId, ctx.organization.id), eq(performanceTemplate.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('performance_template');
  return row;
}

/** A published template version, or `not_found`. */
export async function findTemplateVersion(ctx: OperationContext, id: Id): Promise<VersionRow> {
  const [row] = await ctx.tx.select().from(performanceTemplateVersion)
    .where(and(eq(performanceTemplateVersion.organizationId, ctx.organization.id), eq(performanceTemplateVersion.id, id)));
  if (!row) throw notFound('performance_template');
  return row;
}

export async function templateVersionView(ctx: OperationContext, row: VersionRow): Promise<TemplateVersionView> {
  return {
    id: row.id,
    templateId: row.templateId,
    number: row.number,
    name: row.name,
    description: row.description ?? null,
    definition: row.definition,
    developmentOnly: !hasOverall(row.definition),
    ratingScale: row.ratingScaleId ? await ratingScaleOf(ctx, row.ratingScaleId) : null,
    publishedAt: row.publishedAt,
  };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function templateView(ctx: OperationContext, row: TemplateRow): Promise<TemplateView> {
  const versions = await ctx.tx.select().from(performanceTemplateVersion)
    .where(and(eq(performanceTemplateVersion.organizationId, ctx.organization.id), eq(performanceTemplateVersion.templateId, row.id)))
    .orderBy(desc(performanceTemplateVersion.number));
  const current = versions.find(version => version.id === row.currentVersionId) ?? null;
  const parsed = parseDefinition(row.draft.definition);
  const problems = parsed.ok ? [...publicationProblems(parsed.definition, { goalsAvailable: goalsSource(ctx) !== null })] : parsed.issues;
  if (parsed.ok && parsed.definition.ratingScaleId) {
    const [scale] = await ctx.tx.select({ id: performanceRatingScale.id }).from(performanceRatingScale)
      .where(and(eq(performanceRatingScale.organizationId, ctx.organization.id), eq(performanceRatingScale.id, Id.parse(parsed.definition.ratingScaleId))));
    if (!scale) problems.push({ path: ['ratingScaleId'], message: 'rating_scale_unknown' });
  }
  return {
    id: row.id,
    code: row.code,
    state: row.state,
    version: row.version,
    draft: row.draft,
    problems,
    unpublishedChanges: !current || !sameJson(current.definition, row.draft.definition) || !sameJson(current.name, row.draft.name) || !sameJson(current.description ?? null, row.draft.description),
    current: current ? await templateVersionView(ctx, current) : null,
    versions: versions.map(version => ({ id: version.id, number: version.number, publishedAt: version.publishedAt })),
  };
}

export interface SaveTemplateDraftInput {
  /** The template whose draft is replaced; none creates one. */
  readonly templateId?: Id | null;
  readonly code: string;
  readonly name: LocalizedText;
  readonly description?: LocalizedText | null;
  readonly definition: unknown;
  readonly id?: Id;
}

/** Creates a template or replaces its draft (send the version last read when editing). */
export const saveTemplateDraft = defineCommand('performance.saveTemplateDraft', async (ctx, input: SaveTemplateDraftInput): Promise<TemplateView> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  if (typeof input.code !== 'string' || !TEMPLATE_CODE.test(input.code)) throw refuse('invalid_input', 'code_invalid', ['code']);
  const name = checkText(input.name, ['name'])!;
  const description = checkText(input.description, ['description'], { optional: true });
  const parsed = parseDefinition(input.definition);
  if (!parsed.ok) {
    throw refuse('invalid_input', 'definition_invalid', ['definition', ...(parsed.issues[0]?.path ?? [])]);
  }
  const draft = { name, description, definition: parsed.definition };
  const now = ctx.clock.now();
  if (input.templateId) {
    const row = await findTemplate(ctx, input.templateId, { lock: true });
    ctx.expectVersion(row.version);
    if (row.state === 'retired') throw refuse('domain_rule_violated', 'template_retired');
    const [taken] = await ctx.tx.select({ id: performanceTemplate.id }).from(performanceTemplate)
      .where(and(eq(performanceTemplate.organizationId, ctx.organization.id), eq(performanceTemplate.code, input.code)));
    if (taken && taken.id !== row.id) throw refuse('invalid_input', 'code_taken', ['code']);
    const [updated] = await ctx.tx.update(performanceTemplate)
      .set({ code: input.code, draft, updatedAt: now, updatedBy: actorLabel(ctx), version: row.version + 1 })
      .where(eq(performanceTemplate.id, row.id))
      .returning();
    await recordAuditEvent(ctx, {
      action: 'performance.template.draft_saved',
      subject: { kind: templateKind, id: row.id },
      changes: [{ table: performanceTemplate, id: row.id, fields: [performanceTemplate.draft] }],
    });
    return templateView(ctx, updated!);
  }
  const [taken] = await ctx.tx.select({ id: performanceTemplate.id }).from(performanceTemplate)
    .where(and(eq(performanceTemplate.organizationId, ctx.organization.id), eq(performanceTemplate.code, input.code)));
  if (taken) throw refuse('invalid_input', 'code_taken', ['code']);
  const [created] = await ctx.tx.insert(performanceTemplate).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    code: input.code,
    state: 'draft',
    draft,
    updatedAt: now,
    updatedBy: actorLabel(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'performance.template.created',
    subject: { kind: templateKind, id: created!.id },
    changes: [{ table: performanceTemplate, id: created!.id, fields: [{ column: performanceTemplate.code, to: input.code }, performanceTemplate.draft] }],
  });
  return templateView(ctx, created!);
});

/**
 * Publishes a template's draft as its next version (send the version last read): refused while the
 * draft has problems (`details.problems`) or equals the version in force.
 */
export const publishTemplate = defineCommand('performance.publishTemplate', async (ctx, input: { templateId: Id; versionId?: Id }): Promise<TemplateView> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const row = await findTemplate(ctx, input.templateId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state === 'retired') throw refuse('domain_rule_violated', 'template_retired');
  const view = await templateView(ctx, row);
  if (view.problems.length > 0) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.performance.errors.template_incomplete',
      message: 'performance: template_incomplete',
      details: { rule: 'template_incomplete', problems: view.problems },
    });
  }
  if (!view.unpublishedChanges) throw refuse('domain_rule_violated', 'nothing_to_publish');
  await checkTalentPins(ctx, row.draft.definition, row.draft.definition.ratingScaleId
    ? (await findScale(ctx, row.draft.definition.ratingScaleId as Id)).labels.map(label => label.code)
    : []);
  const [last] = await ctx.tx.select({ number: performanceTemplateVersion.number }).from(performanceTemplateVersion)
    .where(and(eq(performanceTemplateVersion.organizationId, ctx.organization.id), eq(performanceTemplateVersion.templateId, row.id)))
    .orderBy(desc(performanceTemplateVersion.number))
    .limit(1);
  const [version] = await ctx.tx.insert(performanceTemplateVersion).values({
    id: input.versionId ?? newId(),
    organizationId: ctx.organization.id,
    templateId: row.id,
    number: (last?.number ?? 0) + 1,
    name: row.draft.name,
    description: row.draft.description,
    definition: row.draft.definition,
    ratingScaleId: row.draft.definition.ratingScaleId ? Id.parse(row.draft.definition.ratingScaleId) : null,
    publishedAt: ctx.clock.now(),
    publishedBy: actorLabel(ctx),
  }).returning();
  const [updated] = await ctx.tx.update(performanceTemplate)
    .set({ state: 'published', currentVersionId: version!.id, version: row.version + 1 })
    .where(eq(performanceTemplate.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.template.published',
    subject: { kind: templateKind, id: row.id },
    changes: [
      { table: performanceTemplateVersion, id: version!.id, fields: [{ column: performanceTemplateVersion.number, to: version!.number }] },
      { table: performanceTemplate, id: row.id, fields: [{ column: performanceTemplate.state, from: row.state, to: 'published' }] },
    ],
  });
  return templateView(ctx, updated!);
});

export interface TemplateRowView {
  readonly id: Id;
  readonly code: string;
  readonly state: TemplateState;
  readonly name: LocalizedText;
  readonly version: number;
  readonly currentVersion: { readonly id: Id; readonly number: number; readonly developmentOnly: boolean } | null;
  readonly unpublishedChanges: boolean;
}

/**
 * Every template, by code. HR running cycles (`huvela.performance.manage`) lists the published ones
 * to launch from; configuring needs `huvela.performance.configure`.
 */
export const templates = defineQuery('performance.templates', async (ctx, _input: Record<string, never>): Promise<TemplateRowView[]> => {
  if (!ctx.can(PERFORMANCE_MANAGE)) requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const rows = await ctx.tx.select().from(performanceTemplate)
    .where(eq(performanceTemplate.organizationId, ctx.organization.id))
    .orderBy(asc(performanceTemplate.code));
  const currentIds = rows.flatMap(row => (row.currentVersionId ? [row.currentVersionId] : []));
  const versions = currentIds.length === 0
    ? []
    : await ctx.tx.select().from(performanceTemplateVersion)
        .where(and(eq(performanceTemplateVersion.organizationId, ctx.organization.id), inArray(performanceTemplateVersion.id, currentIds)));
  const byId = new Map(versions.map(version => [version.id, version]));
  return rows.map((row) => {
    const current = row.currentVersionId ? byId.get(row.currentVersionId) ?? null : null;
    return {
      id: row.id,
      code: row.code,
      state: row.state,
      name: row.draft.name,
      version: row.version,
      currentVersion: current ? { id: current.id, number: current.number, developmentOnly: !hasOverall(current.definition) } : null,
      unpublishedChanges: !current || !sameJson(current.definition, row.draft.definition) || !sameJson(current.name, row.draft.name),
    };
  });
});

/** One template with its draft, problems and versions. */
export const template = defineQuery('performance.template', async (ctx, input: { templateId: Id }): Promise<TemplateView> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  return templateView(ctx, await findTemplate(ctx, input.templateId));
});

/** A sample competency, for a preview with no reviewee. */
const SAMPLE_COMPETENCY: FormCompetency = {
  competencyId: '00000000-0000-7000-8000-000000000000',
  code: 'sample',
  versionId: '00000000-0000-7000-8000-000000000000',
  scaleVersionId: '00000000-0000-7000-8000-000000000000',
  expectedLevel: 3,
  name: { 'pt-br': 'Competência do perfil da pessoa', 'en': 'A competency of the person\'s profile', 'es': 'Una competencia del perfil de la persona' },
  description: {},
  levels: [1, 2, 3, 4, 5].map(level => ({ level, name: { 'pt-br': `Nível ${level}`, 'en': `Level ${level}`, 'es': `Nivel ${level}` }, anchor: {} })),
};

/**
 * The form a Relation answers under a template's draft, as it would be generated: with one sample
 * competency line standing for the reviewee's profile. `null` when the Relation answers nothing.
 */
export const previewForm = defineQuery('performance.previewForm', async (ctx, input: { templateId: Id; relation: Relation }): Promise<FormView | null> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const row = await findTemplate(ctx, input.templateId);
  if (input.relation !== 'self' && input.relation !== 'manager') throw refuse('invalid_input', 'relation_invalid', ['relation']);
  return buildForm({ definition: row.draft.definition, relation: input.relation, title: row.draft.name, competencies: [SAMPLE_COMPETENCY] })?.form ?? null;
});
