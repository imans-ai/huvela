/**
 * Journey Templates: HR writes a draft in the editor (selection, Phases and
 * items), publishes it as an immutable version, retires a template and orders the templates of a
 * kind. Each command needs `huvela.journeys.configure`; reading them needs it or
 * `huvela.journeys.view`.
 *
 * - `saveTemplateDraft(ctx, { templateId?, kind, name, selection, definition, autoOpen? })`: a new
 *   template (last in its kind's order) or the draft of an existing one; the draft is kept as
 *   written, and checked when published. Send the template's version for an existing one.
 * - `publishTemplate(ctx, { templateId })`: the draft becomes the next version, refused with every
 *   problem when it breaks a rule of `definitionProblems` (keys, Phases, owners, due rules,
 *   cycles, the action catalogue, a Statutory Item held back by an Operational one), and the
 *   draft is cleared. The catch-all keeps an empty selection. No running Journey migrates.
 * - `retireTemplate(ctx, { templateId, reason })`: it is no longer selected; Journeys keep it.
 * - `reorderTemplates(ctx, { kind, templateIds })`: the order selection tries them in, every
 *   active template of the kind listed once; the catch-all is tried last wherever it stands.
 * - Reads: `templates(ctx, { kind? })` and `template(ctx, { id })` (with its draft, the version in
 *   force, the earlier versions, the action catalogue and the kind's Reference Dates).
 *
 * The selection keeps its own versioned predicates over the typed relationship predicates of
 * `people-port`: it does not use the `audience` kernel.
 */
import { and, asc, desc, eq, inArray, isNull, max } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import type { RelationshipPredicate } from '../../../kernel/people-port';
import type { Instant } from '../../../kernel/time';
import { definitionProblems, selectionProblems } from './definition';
import { type JourneyKind, REFERENCE_DATES, type TemplateDefinition, type TemplateState } from './domain/model';
import { JOURNEYS_CONFIGURE, JOURNEYS_VIEW, noPermission, notFound, refuse, templateKind, templateVersionKind } from './kinds';
import { actionCatalogue, catalogueEntry } from './ports';
import { journeysTemplate, journeysTemplateVersion } from './schema';

type TemplateRow = typeof journeysTemplate.$inferSelect;
type VersionRow = typeof journeysTemplateVersion.$inferSelect;

export interface TemplateSummary {
  readonly id: Id;
  readonly kind: JourneyKind;
  readonly name: string;
  readonly position: number;
  readonly catchAll: boolean;
  /** `draft` until a first version is published; `retired` once retired. */
  readonly state: TemplateState;
  readonly hasDraft: boolean;
  /** The number of the version in force, if any. */
  readonly publishedNumber: number | null;
  readonly publishedAt: Instant | null;
  readonly version: number;
}

export interface TemplateVersionView {
  readonly id: Id;
  readonly number: number;
  readonly selection: readonly RelationshipPredicate[];
  readonly definition: TemplateDefinition;
  readonly autoOpen: boolean;
  readonly publishedAt: Instant;
}

export interface TemplateDetail extends TemplateSummary {
  readonly draft: {
    readonly selection: readonly RelationshipPredicate[];
    readonly definition: TemplateDefinition;
    readonly autoOpen: boolean;
    readonly savedAt: Instant | null;
  } | null;
  readonly current: TemplateVersionView | null;
  readonly versions: readonly { readonly id: Id; readonly number: number; readonly publishedAt: Instant }[];
  /** What a template may name, with whether it is provided in this installation. */
  readonly actions: ReturnType<typeof actionCatalogue>;
  readonly referenceDates: readonly string[];
}

const ofOrganization = (ctx: OperationContext) => eq(journeysTemplate.organizationId, ctx.organization.id);

function requireConfigure(ctx: OperationContext): void {
  if (!ctx.can(JOURNEYS_CONFIGURE)) throw noPermission(JOURNEYS_CONFIGURE);
}

function requireRead(ctx: OperationContext): void {
  if (!ctx.can(JOURNEYS_CONFIGURE) && !ctx.can(JOURNEYS_VIEW)) throw noPermission(JOURNEYS_VIEW);
}

async function findTemplate(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<TemplateRow> {
  const query = ctx.tx.select().from(journeysTemplate).where(and(ofOrganization(ctx), eq(journeysTemplate.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('journey_template');
  return row;
}

async function versionsOf(ctx: OperationContext, templateIds: readonly Id[]): Promise<VersionRow[]> {
  if (templateIds.length === 0) return [];
  return ctx.tx.select().from(journeysTemplateVersion)
    .where(and(eq(journeysTemplateVersion.organizationId, ctx.organization.id), inArray(journeysTemplateVersion.templateId, [...templateIds])))
    .orderBy(desc(journeysTemplateVersion.number));
}

function summaryOf(row: TemplateRow, current: VersionRow | undefined): TemplateSummary {
  const state: TemplateState = row.retiredAt ? 'retired' : current ? 'published' : 'draft';
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    position: row.position,
    catchAll: row.catchAll,
    state,
    hasDraft: row.draftDefinition !== null,
    publishedNumber: current?.number ?? null,
    publishedAt: current?.publishedAt ?? null,
    version: row.version,
  };
}

const versionView = (row: VersionRow): TemplateVersionView => ({
  id: row.id, number: row.number, selection: row.selection, definition: row.definition, autoOpen: row.autoOpen, publishedAt: row.publishedAt,
});

async function detailOf(ctx: OperationContext, row: TemplateRow): Promise<TemplateDetail> {
  const versions = await versionsOf(ctx, [row.id]);
  const current = versions[0];
  return {
    ...summaryOf(row, current),
    draft: row.draftDefinition
      ? { selection: row.draftSelection ?? [], definition: row.draftDefinition, autoOpen: row.draftAutoOpen ?? false, savedAt: row.draftSavedAt }
      : null,
    current: current ? versionView(current) : null,
    versions: versions.map(version => ({ id: version.id, number: version.number, publishedAt: version.publishedAt })),
    actions: actionCatalogue(),
    referenceDates: REFERENCE_DATES[row.kind],
  };
}

export interface SaveDraftInput {
  readonly templateId?: Id | null;
  readonly kind: JourneyKind;
  readonly name: string;
  readonly selection: readonly RelationshipPredicate[];
  readonly definition: TemplateDefinition;
  readonly autoOpen?: boolean;
}

/** Inserts a template (last of its kind unless it is the catch-all) and returns its row. */
async function insertTemplate(ctx: CommandContext, values: { kind: JourneyKind; name: string; catchAll: boolean; defaultKey: string | null; id?: Id }): Promise<TemplateRow> {
  const [last] = await ctx.tx.select({ position: max(journeysTemplate.position) }).from(journeysTemplate)
    .where(and(ofOrganization(ctx), eq(journeysTemplate.kind, values.kind)));
  const [row] = await ctx.tx.insert(journeysTemplate).values({
    id: values.id ?? newId(),
    organizationId: ctx.organization.id,
    kind: values.kind,
    name: values.name,
    position: (last?.position ?? 0) + 1,
    catchAll: values.catchAll,
    defaultKey: values.defaultKey,
  }).returning();
  return row!;
}

/** Writes a draft on a template (new or existing), audited. */
export async function writeDraft(ctx: CommandContext, input: SaveDraftInput & { id?: Id }, existing: TemplateRow | null): Promise<TemplateRow> {
  const name = input.name.trim();
  if (!name) throw refuse('invalid_input', 'template_name_required', ['name']);
  const draft = { draftSelection: input.selection, draftDefinition: input.definition, draftAutoOpen: input.autoOpen ?? false, draftSavedAt: ctx.clock.now() };
  if (!existing) {
    const created = await insertTemplate(ctx, { kind: input.kind, name, catchAll: false, defaultKey: null, ...(input.id ? { id: input.id } : {}) });
    const [row] = await ctx.tx.update(journeysTemplate).set(draft).where(and(ofOrganization(ctx), eq(journeysTemplate.id, created.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'journeys.template.created',
      subject: { kind: templateKind, id: created.id },
      changes: [{ table: journeysTemplate, id: created.id, fields: [journeysTemplate.kind, journeysTemplate.name, journeysTemplate.draftDefinition] }],
    });
    return row!;
  }
  if (existing.kind !== input.kind) throw refuse('invalid_input', 'template_kind_fixed', ['kind']);
  if (existing.retiredAt) throw refuse('domain_rule_violated', 'template_retired');
  const [row] = await ctx.tx.update(journeysTemplate).set({ ...draft, name, version: existing.version + 1 })
    .where(and(ofOrganization(ctx), eq(journeysTemplate.id, existing.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.template.draft_saved',
    subject: { kind: templateKind, id: existing.id },
    changes: [{ table: journeysTemplate, id: existing.id, fields: [{ column: journeysTemplate.name, from: existing.name, to: name }, journeysTemplate.draftDefinition, journeysTemplate.draftSelection] }],
  });
  return row!;
}

export const saveTemplateDraft = defineCommand('journeys.saveTemplateDraft', async (ctx, input: SaveDraftInput): Promise<TemplateDetail> => {
  requireConfigure(ctx);
  const existing = input.templateId ? await findTemplate(ctx, input.templateId, { lock: true }) : null;
  if (existing) ctx.expectVersion(existing.version);
  return detailOf(ctx, await writeDraft(ctx, input, existing));
});

/** Every problem of a draft, as one `invalid_input` the editor shows inline. */
function publicationRefusal(problems: readonly { rule: string; path: readonly (string | number)[] }[]): HuvelaError {
  const first = problems[0]!;
  const i18nKey = `huvela.journeys.engine.errors.template.${first.rule}`;
  return new HuvelaError('invalid_input', {
    i18nKey,
    params: { count: problems.length },
    message: `journeys: the draft cannot be published (${problems.map(problem => problem.rule).join(', ')})`,
    details: {
      rule: `template.${first.rule}`,
      issues: problems.map(problem => ({ path: problem.path.map(String), code: problem.rule, message: `huvela.journeys.engine.errors.template.${problem.rule}` })),
    },
  });
}

/** The draft's problems, or none. */
export function draftProblems(row: Pick<TemplateRow, 'kind' | 'catchAll'>, selection: readonly RelationshipPredicate[], definition: TemplateDefinition) {
  const problems = [
    ...selectionProblems(selection),
    ...definitionProblems(definition, { kind: row.kind, actions: catalogueEntry }).map(problem => ({ ...problem, path: ['definition', ...problem.path] })),
  ];
  if (row.catchAll && selection.length > 0) problems.unshift({ rule: 'catch_all_selection', path: ['selection'] });
  return problems;
}

/** Publishes a template's draft as its next version, audited. */
export async function writePublication(ctx: CommandContext, row: TemplateRow): Promise<VersionRow> {
  if (row.retiredAt) throw refuse('domain_rule_violated', 'template_retired');
  if (!row.draftDefinition) throw refuse('domain_rule_violated', 'template_no_draft');
  const selection = row.draftSelection ?? [];
  const problems = draftProblems(row, selection, row.draftDefinition);
  if (problems.length > 0) throw publicationRefusal(problems);
  const [last] = await ctx.tx.select({ number: max(journeysTemplateVersion.number) }).from(journeysTemplateVersion)
    .where(and(eq(journeysTemplateVersion.organizationId, ctx.organization.id), eq(journeysTemplateVersion.templateId, row.id)));
  const [version] = await ctx.tx.insert(journeysTemplateVersion).values({
    organizationId: ctx.organization.id,
    templateId: row.id,
    number: (last?.number ?? 0) + 1,
    selection,
    definition: row.draftDefinition,
    autoOpen: row.draftAutoOpen ?? false,
    publishedAt: ctx.clock.now(),
    publishedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
  }).returning();
  await ctx.tx.update(journeysTemplate).set({ draftSelection: null, draftDefinition: null, draftAutoOpen: null, draftSavedAt: null, version: row.version + 1 })
    .where(and(ofOrganization(ctx), eq(journeysTemplate.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'journeys.template.published',
    subject: { kind: templateVersionKind, id: version!.id },
    changes: [
      { table: journeysTemplateVersion, id: version!.id, fields: [journeysTemplateVersion.templateId, { column: journeysTemplateVersion.number, to: version!.number }] },
      { table: journeysTemplate, id: row.id, fields: [journeysTemplate.draftDefinition] },
    ],
  });
  return version!;
}

export const publishTemplate = defineCommand('journeys.publishTemplate', async (ctx, input: { templateId: Id }): Promise<TemplateDetail> => {
  requireConfigure(ctx);
  const row = await findTemplate(ctx, input.templateId, { lock: true });
  ctx.expectVersion(row.version);
  await writePublication(ctx, row);
  return detailOf(ctx, await findTemplate(ctx, row.id));
});

export const retireTemplate = defineCommand('journeys.retireTemplate', async (ctx, input: { templateId: Id; reason: string }): Promise<TemplateDetail> => {
  requireConfigure(ctx);
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findTemplate(ctx, input.templateId, { lock: true });
  ctx.expectVersion(row.version);
  if (row.retiredAt) throw refuse('domain_rule_violated', 'template_retired');
  const [after] = await ctx.tx.update(journeysTemplate).set({ retiredAt: ctx.clock.now(), version: row.version + 1 })
    .where(and(ofOrganization(ctx), eq(journeysTemplate.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.template.retired',
    subject: { kind: templateKind, id: row.id },
    reason,
    changes: [{ table: journeysTemplate, id: row.id, fields: [journeysTemplate.retiredAt] }],
  });
  return detailOf(ctx, after!);
});

export const reorderTemplates = defineCommand('journeys.reorderTemplates', async (ctx, input: { kind: JourneyKind; templateIds: readonly Id[] }): Promise<TemplateSummary[]> => {
  requireConfigure(ctx);
  const rows = await ctx.tx.select().from(journeysTemplate)
    .where(and(ofOrganization(ctx), eq(journeysTemplate.kind, input.kind), isNull(journeysTemplate.retiredAt)))
    .for('update');
  const active = new Set(rows.map(row => row.id));
  const given = new Set(input.templateIds);
  if (active.size === 0 || given.size !== input.templateIds.length || given.size !== active.size || [...given].some(id => !active.has(id))) {
    throw refuse('invalid_input', 'order_incomplete', ['templateIds']);
  }
  const changed: TemplateRow[] = [];
  for (const [index, id] of input.templateIds.entries()) {
    const row = rows.find(item => item.id === id)!;
    if (row.position === index + 1) continue;
    const [after] = await ctx.tx.update(journeysTemplate).set({ position: index + 1, version: row.version + 1 })
      .where(and(ofOrganization(ctx), eq(journeysTemplate.id, id))).returning();
    changed.push(after!);
  }
  if (changed.length > 0) {
    for (const row of changed) {
      await recordAuditEvent(ctx, {
        action: 'journeys.template.reordered',
        subject: { kind: templateKind, id: row.id },
        changes: [{ table: journeysTemplate, id: row.id, fields: [{ column: journeysTemplate.position, to: row.position }] }],
      });
    }
  }
  else {
    await recordAuditEvent(ctx, { action: 'journeys.template.order_confirmed', subject: { kind: templateKind, id: input.templateIds[0]! } });
  }
  return templateSummaries(ctx, input.kind);
});

/** The templates of a kind (or every kind) in selection order, the catch-all last, retired ones at the end. */
async function templateSummaries(ctx: OperationContext, kind: JourneyKind | null): Promise<TemplateSummary[]> {
  const rows = await ctx.tx.select().from(journeysTemplate)
    .where(and(ofOrganization(ctx), ...(kind ? [eq(journeysTemplate.kind, kind)] : [])))
    .orderBy(asc(journeysTemplate.kind), asc(journeysTemplate.position));
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  const rank = (row: TemplateRow) => (row.retiredAt ? 2 : row.catchAll ? 1 : 0);
  return rows
    .sort((a, b) => a.kind.localeCompare(b.kind) || rank(a) - rank(b) || a.position - b.position)
    .map(row => summaryOf(row, versions.find(version => version.templateId === row.id)));
}

export const templates = defineQuery('journeys.templates', async (ctx, input: { kind?: JourneyKind | null }): Promise<TemplateSummary[]> => {
  requireRead(ctx);
  return templateSummaries(ctx, input.kind ?? null);
});

export const template = defineQuery('journeys.template', async (ctx, input: { id: Id }): Promise<TemplateDetail> => {
  requireRead(ctx);
  return detailOf(ctx, await findTemplate(ctx, input.id));
});

/** A published, active template of a kind as the resolver reads it. */
export interface ActiveTemplate {
  readonly row: TemplateRow;
  readonly version: VersionRow;
}

/** The active templates of a kind with their version in force, in the Organization's order. */
export async function activeTemplates(ctx: OperationContext, kind: JourneyKind): Promise<ActiveTemplate[]> {
  const rows = await ctx.tx.select().from(journeysTemplate)
    .where(and(ofOrganization(ctx), eq(journeysTemplate.kind, kind), isNull(journeysTemplate.retiredAt)))
    .orderBy(asc(journeysTemplate.position));
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  return rows.flatMap((row) => {
    const version = versions.find(item => item.templateId === row.id);
    return version ? [{ row, version }] : [];
  });
}

/** One version and its template, or `not_found`. */
export async function versionWithTemplate(ctx: OperationContext, versionId: Id): Promise<ActiveTemplate> {
  const [version] = await ctx.tx.select().from(journeysTemplateVersion)
    .where(and(eq(journeysTemplateVersion.organizationId, ctx.organization.id), eq(journeysTemplateVersion.id, versionId)));
  if (!version) throw notFound('journey_template');
  return { row: await findTemplate(ctx, version.templateId), version };
}

/**
 * A template for the editor's preview: its draft when it has one (as a version numbered after the
 * one in force), else the version in force.
 */
export async function previewableTemplate(ctx: OperationContext, templateId: Id): Promise<{ row: TemplateRow; selection: readonly RelationshipPredicate[]; definition: TemplateDefinition; versionId: Id | null; number: number }> {
  const row = await findTemplate(ctx, templateId);
  const [current] = await versionsOf(ctx, [row.id]);
  if (row.draftDefinition) return { row, selection: row.draftSelection ?? [], definition: row.draftDefinition, versionId: null, number: (current?.number ?? 0) + 1 };
  if (!current) throw refuse('domain_rule_violated', 'template_no_draft');
  return { row, selection: current.selection, definition: current.definition, versionId: current.id, number: current.number };
}

/** Installs a shipped template with its first version published, unless its default key is taken (reference defaults, demo). */
export async function installTemplate(
  ctx: CommandContext,
  input: { kind: JourneyKind; name: string; catchAll: boolean; defaultKey: string; selection: readonly RelationshipPredicate[]; definition: TemplateDefinition; autoOpen?: boolean; id?: Id },
): Promise<Id> {
  const [taken] = await ctx.tx.select({ id: journeysTemplate.id }).from(journeysTemplate)
    .where(and(ofOrganization(ctx), eq(journeysTemplate.defaultKey, input.defaultKey)));
  if (taken) return taken.id;
  const created = await insertTemplate(ctx, { kind: input.kind, name: input.name, catchAll: input.catchAll, defaultKey: input.defaultKey, ...(input.id ? { id: input.id } : {}) });
  const [row] = await ctx.tx.update(journeysTemplate)
    .set({ draftSelection: input.selection, draftDefinition: input.definition, draftAutoOpen: input.autoOpen ?? false, draftSavedAt: ctx.clock.now() })
    .where(and(ofOrganization(ctx), eq(journeysTemplate.id, created.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'journeys.template.created',
    subject: { kind: templateKind, id: created.id },
    changes: [{ table: journeysTemplate, id: created.id, fields: [journeysTemplate.kind, journeysTemplate.name, journeysTemplate.defaultKey] }],
  });
  await writePublication(ctx, row!);
  return created.id;
}
