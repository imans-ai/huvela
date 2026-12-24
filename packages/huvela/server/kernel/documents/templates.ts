/**
 * Document Templates: text with registered Merge Fields, published as immutable versions, from
 * which Huvela generates Documents as HTML.
 *
 * - Merge Fields are declared in code (`defineMergeField`) with a copy key, a Data Class and,
 *   when the module can work the value out itself, a `resolve` function; they are registered from
 *   a composition file (`registerMergeField`). This module registers three: the Person's everyday
 *   name, the Legal Entity's legal name and the date of generation.
 * - `createTemplate` and `publishTemplateVersion` (Organization settings, `huvela.templates.manage`):
 *   a body naming an unknown field or holding an expression is refused; a published version never
 *   changes, a change is a new version.
 * - `generateDocument` (under `huvela.documents.manage` for the template's class and the Person):
 *   the values of the fields the version names (resolved here, or given by the caller for fields
 *   without a resolver) are the input snapshot; the rendered HTML is stored as an issued Document of
 *   origin `generated`, with the template version, the renderer version and the snapshot.
 * - Reads: `listTemplates`, `getTemplate` (with every version), `mergeFields`.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DataClass } from '../access';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId } from '../ids';
import { people } from '../people-port';
import { getLegalEntity } from '../structure';
import { RENDERER_VERSION, parseBody, renderTemplate } from './domain/templates';
import { type Anchors, type DocumentView, actorId, authorizeManage, checkType, createDocument, readingDate, resolveAnchors, viewsOf } from './documents';
import { TEMPLATES, documentKind, documentTemplateKind } from './kinds';
import { type document, documentGeneration, documentTemplate, documentTemplateVersion } from './schema';

// ---------------------------------------------------------------------------------------------
// Merge Fields

/** What a field's resolver gets: whom the Document is about. */
export interface MergeContext {
  readonly anchors: Anchors;
  readonly language: string;
}

export interface MergeField {
  /** Lowercase segments joined by dots: `person.name`. */
  readonly key: string;
  readonly labelKey: string;
  /** The class of its value; a template's class must cover it. */
  readonly dataClass: DataClass;
  /** Works the value out; without one the caller of `generateDocument` gives it. */
  readonly resolve?: (ctx: OperationContext, context: MergeContext) => Promise<string>;
}

const FIELD_KEY = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;

export function defineMergeField(field: MergeField): MergeField {
  const key = field.resolve ? field.key : field.key.replace(/\.\*$/, '');
  if (!FIELD_KEY.test(key)) throw new TypeError(`A Merge Field key is lowercase segments joined by dots, not "${field.key}"`);
  return Object.freeze({ ...field });
}

const fields = new Map<string, MergeField>();
const fieldOf = (key: string) => fields.get(key) ?? fields.get(`${key.slice(0, key.lastIndexOf('.'))}.*`);

/** Registers Merge Fields (from a composition file). Returns the unregistration, for tests. */
export function registerMergeField(...items: MergeField[]): () => void {
  for (const item of items) fields.set(item.key, item);
  return () => {
    for (const item of items) {
      if (fields.get(item.key) === item) fields.delete(item.key);
    }
  };
}

/** The Person's everyday name. */
export const personNameField = defineMergeField({
  key: 'person.name',
  labelKey: 'huvela.acceptance.fields.person_name',
  dataClass: 'directory',
  resolve: async (ctx, { anchors }) => {
    if (!anchors.personId) return '';
    const names = await people(ctx).displayNames(ctx, { personIds: [anchors.personId], purpose: 'everyday' });
    return names.get(anchors.personId) ?? '';
  },
});

/** The Legal Entity's legal name. */
export const legalEntityNameField = defineMergeField({
  key: 'legal_entity.name',
  labelKey: 'huvela.acceptance.fields.legal_entity_name',
  dataClass: 'directory',
  resolve: async (ctx, { anchors }) => (await getLegalEntity(ctx, { id: anchors.legalEntityId })).legalName,
});

/** The date the Document is generated (ISO 8601, as written in the Organization's records). */
export const generationDateField = defineMergeField({
  key: 'document.date',
  labelKey: 'huvela.acceptance.fields.document_date',
  dataClass: 'directory',
  resolve: async ctx => readingDate(ctx),
});

export const BUILT_IN_FIELDS = [personNameField, legalEntityNameField, generationDateField] as const;

export interface MergeFieldView {
  readonly key: string;
  readonly labelKey: string;
  readonly dataClass: DataClass;
  /** Whether Huvela works the value out; otherwise the caller gives it. */
  readonly resolved: boolean;
}

/** The registered Merge Fields, by key. */
export const mergeFields = defineQuery('documents.mergeFields', async (_ctx, _input: Record<string, never>): Promise<MergeFieldView[]> =>
  [...fields.values()]
    .map(field => ({ key: field.key, labelKey: field.labelKey, dataClass: field.dataClass, resolved: field.resolve !== undefined }))
    .sort((a, b) => a.key.localeCompare(b.key)));

// ---------------------------------------------------------------------------------------------
// Views and errors

type TemplateRow = typeof documentTemplate.$inferSelect;
type TemplateVersionRow = typeof documentTemplateVersion.$inferSelect;

export interface TemplateVersionView {
  readonly id: Id;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly fields: readonly string[];
  readonly bodyHash: string;
  readonly publishedAt: string;
}

export interface TemplateView {
  readonly id: Id;
  readonly code: string;
  readonly name: string;
  readonly type: string;
  readonly dataClass: DataClass;
  readonly current: TemplateVersionView | null;
  readonly versionCount: number;
  readonly version: number;
}

export interface TemplateDetail extends TemplateView {
  /** Every version, newest first. */
  readonly versions: readonly TemplateVersionView[];
}

function versionView(row: TemplateVersionRow): TemplateVersionView {
  return { id: row.id, number: row.number, title: row.title, body: row.body, fields: row.fields, bodyHash: row.bodyHash, publishedAt: row.publishedAt };
}

function templateView(row: TemplateRow, versions: readonly TemplateVersionRow[]): TemplateView {
  const current = versions.find(version => version.id === row.currentVersionId);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.typeCode,
    dataClass: row.dataClass,
    current: current ? versionView(current) : null,
    versionCount: row.versionCount,
    version: row.version,
  };
}

function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, fields: readonly string[], params: Record<string, string> = {}): HuvelaError {
  return new HuvelaError(code, {
    i18nKey: `huvela.acceptance.errors.${rule}`,
    params,
    message: `documents: ${rule}`,
    details: { rule: `documents.${rule}`, fields },
  });
}

const templateNotFound = () => new HuvelaError('not_found', { params: { subject: 'document_template' }, message: 'documents: no template' });

function checkSettings(ctx: OperationContext): void {
  if (!ctx.can(TEMPLATES)) throw new HuvelaError('no_permission', { params: { permission: TEMPLATES } });
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

async function versionsOf(ctx: OperationContext, templateIds: readonly Id[]): Promise<TemplateVersionRow[]> {
  if (templateIds.length === 0) return [];
  return ctx.tx.select().from(documentTemplateVersion)
    .where(and(eq(documentTemplateVersion.organizationId, ctx.organization.id), inArray(documentTemplateVersion.templateId, [...templateIds])))
    .orderBy(desc(documentTemplateVersion.number));
}

async function lockTemplate(ctx: CommandContext, id: Id): Promise<TemplateRow> {
  const [row] = await ctx.tx.select().from(documentTemplate)
    .where(and(eq(documentTemplate.organizationId, ctx.organization.id), eq(documentTemplate.id, id)))
    .for('update');
  if (!row) throw templateNotFound();
  return row;
}

/** Checks a body against the registered fields and the template's class; returns the fields it names. */
function checkBody(body: string, dataClass: DataClass): readonly string[] {
  const parsed = parseBody(body, { has: key => fieldOf(key) !== undefined });
  if ('refused' in parsed) throw refuse('invalid_input', parsed.refused, ['body'], { at: parsed.at });
  for (const key of parsed.fields) {
    const field = fieldOf(key);
    if (field && field.dataClass !== dataClass && field.dataClass !== 'directory') {
      throw refuse('invalid_input', 'merge_field_class', ['body'], { at: key });
    }
  }
  return parsed.fields;
}

/** Publishes a new version of a locked template and makes it the one generation uses. */
async function addTemplateVersion(ctx: CommandContext, row: TemplateRow, input: { title: string; body: string; id?: Id }): Promise<{ template: TemplateRow; version: TemplateVersionRow }> {
  const title = input.title.trim();
  if (title === '') throw refuse('invalid_input', 'template_title_required', ['title']);
  const named = checkBody(input.body, row.dataClass);
  const number = row.versionCount + 1;
  const [version] = await ctx.tx.insert(documentTemplateVersion).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    templateId: row.id,
    number,
    title,
    body: input.body,
    fields: [...named],
    bodyHash: sha256(input.body),
    publishedBy: actorId(ctx),
    publishedAt: ctx.clock.now(),
  }).returning();
  const [template] = await ctx.tx.update(documentTemplate)
    .set({ currentVersionId: version!.id, versionCount: number, version: sql`${documentTemplate.version} + 1` })
    .where(eq(documentTemplate.id, row.id))
    .returning();
  return { template: template!, version: version! };
}

const auditSubject = (row: TemplateRow) => ({ kind: documentTemplateKind, id: row.id });

// ---------------------------------------------------------------------------------------------
// Commands

export interface CreateTemplateInput {
  /** The Organization's code for it: lowercase letters, digits and underscores. */
  readonly code: string;
  readonly name: string;
  /** The document-type Catalog code a generated Document gets. Default `generated_letter`. */
  readonly type?: string | null;
  /** The class of what it generates; it must cover every field the body names. */
  readonly dataClass: DataClass;
  /** The first version, published at once. */
  readonly title: string;
  readonly body: string;
  /** For deterministic demo data. */
  readonly id?: Id;
  readonly versionId?: Id;
}

const CODE = /^[a-z][a-z0-9_]{1,59}$/;

/**
 * Inserts a template and publishes its first version; the caller has checked the Permission and
 * records the audit event (`createTemplate`; the demo seed).
 */
export async function newTemplate(ctx: CommandContext, input: CreateTemplateInput): Promise<{ template: TemplateRow; version: TemplateVersionRow }> {
  const code = input.code.trim();
  if (!CODE.test(code)) throw refuse('invalid_input', 'template_code_invalid', ['code']);
  const name = input.name.trim();
  if (name === '') throw refuse('invalid_input', 'template_name_required', ['name']);
  const [taken] = await ctx.tx.select({ id: documentTemplate.id }).from(documentTemplate)
    .where(and(eq(documentTemplate.organizationId, ctx.organization.id), eq(documentTemplate.code, code)));
  if (taken) throw refuse('domain_rule_violated', 'template_code_taken', ['code']);
  const [row] = await ctx.tx.insert(documentTemplate).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    code,
    name,
    typeCode: input.type?.trim() || 'generated_letter',
    dataClass: input.dataClass,
    createdBy: actorId(ctx),
  }).returning();
  return addTemplateVersion(ctx, row!, { title: input.title, body: input.body, ...(input.versionId ? { id: input.versionId } : {}) });
}

/** The audit event of a new template and its first version (`createTemplate`; the demo seed, through `newTemplate`). */
export async function auditTemplateCreated(ctx: CommandContext, published: { template: TemplateRow; version: TemplateVersionRow }): Promise<void> {
  await recordAuditEvent(ctx, {
    action: 'documents.template.created',
    subject: auditSubject(published.template),
    changes: [
      { table: documentTemplate, id: published.template.id, fields: [{ column: documentTemplate.code, to: published.template.code }, { column: documentTemplate.dataClass, to: published.template.dataClass }] },
      { table: documentTemplateVersion, id: published.version.id, fields: [{ column: documentTemplateVersion.number, to: 1 }, { column: documentTemplateVersion.bodyHash, to: published.version.bodyHash }] },
    ],
  });
}

/** Creates a template and publishes its first version (Organization settings, `huvela.templates.manage`). */
export const createTemplate = defineCommand('documents.createTemplate', async (ctx, input: CreateTemplateInput): Promise<TemplateDetail> => {
  checkSettings(ctx);
  return createTemplateFor(ctx, input);
});

/** Publishes a module's reference template inside its audited defaults or demo command. */
export async function createTemplateFor(ctx: CommandContext, input: CreateTemplateInput): Promise<TemplateDetail> {
  const published = await newTemplate(ctx, input);
  await auditTemplateCreated(ctx, published);
  return { ...templateView(published.template, [published.version]), versions: [versionView(published.version)] };
}

/** Publishes a new version of a template (send the template's version last read); earlier versions never change. */
export const publishTemplateVersion = defineCommand('documents.publishTemplateVersion', async (ctx, input: { templateId: Id; title: string; body: string }): Promise<TemplateDetail> => {
  checkSettings(ctx);
  const row = await lockTemplate(ctx, input.templateId);
  ctx.expectVersion(row.version);
  const published = await addTemplateVersion(ctx, row, input);
  await recordAuditEvent(ctx, {
    action: 'documents.template.published',
    subject: auditSubject(row),
    changes: [{ table: documentTemplateVersion, id: published.version.id, fields: [{ column: documentTemplateVersion.number, to: published.version.number }, { column: documentTemplateVersion.bodyHash, to: published.version.bodyHash }] }],
  });
  const versions = await versionsOf(ctx, [row.id]);
  return { ...templateView(published.template, versions), versions: versions.map(versionView) };
});

export interface GenerateDocumentInput {
  readonly templateId: Id;
  /** A specific published version; default the current one. */
  readonly templateVersionId?: Id | null;
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
  readonly legalEntityId?: Id | null;
  /** Values of the fields Huvela does not work out itself. A value for a field it works out is refused. */
  readonly values?: Readonly<Record<string, string>>;
  /** The language the page declares; default `pt-BR`. */
  readonly language?: string | null;
  /** Another record the Document belongs to (a registered subject kind), such as the Movement that generated it. */
  readonly subject?: { readonly kind: string; readonly id: Id } | null;
  /** For deterministic demo data. */
  readonly id?: Id;
}

/** A calling owner checks a pinned template and supplies its own fields before any content is rendered. */
export interface TemplateRenderPolicy {
  readonly values: (template: { readonly type: string; readonly dataClass: DataClass; readonly fields: readonly string[] }) => Readonly<Record<string, string>>;
  readonly requireNonempty?: boolean | undefined;
}

async function renderFrom(ctx: CommandContext, input: {
  version: TemplateVersionRow;
  anchors: Anchors;
  values: Readonly<Record<string, string>>;
  language: string;
  requireNonempty?: boolean | undefined;
}) {
  const { version, anchors, values: given, language } = input;
  const snapshot: Record<string, string> = {};
  for (const key of version.fields) {
    const field = fieldOf(key);
    if (field?.resolve) {
      if (Object.hasOwn(given, key)) throw refuse('invalid_input', 'merge_value_not_expected', ['values'], { at: key });
      snapshot[key] = await field.resolve(ctx, { anchors, language });
    }
    else if (Object.hasOwn(given, key)) snapshot[key] = String(given[key]);
  }
  for (const key of Object.keys(given)) {
    if (!version.fields.includes(key)) throw refuse('invalid_input', 'merge_value_not_expected', ['values'], { at: key });
  }
  if (input.requireNonempty) {
    const missing = version.fields.filter(key => !snapshot[key]?.trim());
    if (missing.length) throw refuse('invalid_input', 'merge_value_missing', ['values'], { at: missing.join(', ') });
  }
  const rendered = renderTemplate({ title: version.title, body: version.body, values: snapshot, language });
  if ('refused' in rendered) throw refuse('invalid_input', rendered.refused, ['values'], { at: rendered.at });
  return { html: rendered.html, snapshot };
}

/**
 * Renders a template version with the values of its fields and stores the result as an issued
 * Document with the record of its generation; the caller has authorised it and records the audit
 * event (`generateDocument`; the demo seed). Returns the Document and the generation's id.
 */
export async function generateFrom(
  ctx: CommandContext,
  input: {
    template: TemplateRow;
    version: TemplateVersionRow;
    anchors: Anchors;
    values: Readonly<Record<string, string>>;
    language: string;
    subject?: { readonly kind: string; readonly id: Id } | null;
    id?: Id;
    requireNonempty?: boolean;
  },
): Promise<{ document: typeof document.$inferSelect; versionId: Id; generationId: Id }> {
  const { template, version, anchors } = input;
  const rendered = await renderFrom(ctx, input);
  const created = await createDocument(ctx, {
    ...(input.id ? { id: input.id } : {}),
    type: template.typeCode,
    anchors,
    ...(input.subject ? { subject: input.subject } : {}),
    dataClass: template.dataClass,
    title: version.title,
    file: { name: `${template.code}.html`, bytes: new TextEncoder().encode(rendered.html), generated: 'text/html' },
    issue: true,
  });
  const generationId = newId();
  await ctx.tx.insert(documentGeneration).values({
    id: generationId,
    organizationId: ctx.organization.id,
    documentId: created.document.id,
    versionId: created.version.id,
    templateVersionId: version.id,
    rendererVersion: RENDERER_VERSION,
    inputSnapshot: rendered.snapshot,
  });
  return { document: created.document, versionId: created.version.id, generationId };
}

/** The audit event of a Document generated from a template version (`generateDocument`; the demo seed, through `generateFrom`). */
export async function auditGenerated(ctx: CommandContext, generated: { document: { id: Id }; generationId: Id }, input: { anchors: Anchors; templateVersionId: Id }): Promise<void> {
  const { anchors } = input;
  await recordAuditEvent(ctx, {
    action: 'documents.document.generated',
    subject: {
      kind: documentKind,
      id: generated.document.id,
      legalEntityId: anchors.legalEntityId,
      ...(anchors.personId ? { personId: anchors.personId } : {}),
      ...(anchors.relationshipId ? { employmentRelationshipId: anchors.relationshipId } : {}),
    },
    changes: [
      {
        table: documentGeneration,
        id: generated.generationId,
        fields: [{ column: documentGeneration.templateVersionId, to: input.templateVersionId }, { column: documentGeneration.rendererVersion, to: RENDERER_VERSION }, documentGeneration.inputSnapshot],
      },
    ],
  });
}

/**
 * Generates a Document from a template version for a subject (under `huvela.documents.manage` for
 * the template's class): the values are the input snapshot, the HTML is stored issued, and the
 * generation keeps the template version, the renderer version and the snapshot.
 */
export const generateDocument = defineCommand('documents.generate', async (ctx, input: GenerateDocumentInput): Promise<DocumentView> => generate(ctx, input, { authorize: true }));

/**
 * The same, for a module that generates a Document for the Organization in its own command (a
 * Movement's contract amendment, generated when its case is approved): no `huvela.documents.manage`
 * is asked of whoever happens to run it. The audit event and the generation's snapshot are the
 * same.
 */
export async function generateDocumentFor(ctx: CommandContext, input: GenerateDocumentInput, policy?: TemplateRenderPolicy): Promise<DocumentView> {
  return generate(ctx, input, { authorize: false, policy });
}

async function templateFor(ctx: OperationContext, input: GenerateDocumentInput) {
  const [template] = await ctx.tx.select().from(documentTemplate)
    .where(and(eq(documentTemplate.organizationId, ctx.organization.id), eq(documentTemplate.id, input.templateId)));
  if (!template) throw templateNotFound();
  const versionId = input.templateVersionId ?? template.currentVersionId;
  const [version] = versionId
    ? await ctx.tx.select().from(documentTemplateVersion)
        .where(and(eq(documentTemplateVersion.organizationId, ctx.organization.id), eq(documentTemplateVersion.id, versionId), eq(documentTemplateVersion.templateId, template.id)))
    : [];
  if (!version) throw templateNotFound();
  return { template, version };
}

/** Renders exactly as generation does. The owner authorizes the preview; nothing is stored. */
export async function previewDocumentFor(ctx: CommandContext, input: GenerateDocumentInput, policy: TemplateRenderPolicy): Promise<string> {
  const { template, version } = await templateFor(ctx, input);
  const anchors = await resolveAnchors(ctx, input);
  await checkType(ctx, { type: template.typeCode, legalEntityId: anchors.legalEntityId });
  const values = policy.values({ type: template.typeCode, dataClass: template.dataClass, fields: version.fields });
  return (await renderFrom(ctx, { version, anchors, values, language: input.language?.trim() || 'pt-BR', requireNonempty: policy.requireNonempty })).html;
}

async function generate(ctx: CommandContext, input: GenerateDocumentInput, options: { authorize: boolean; policy?: TemplateRenderPolicy | undefined }): Promise<DocumentView> {
  const { template, version } = await templateFor(ctx, input);
  const anchors = await resolveAnchors(ctx, input);
  await checkType(ctx, { type: template.typeCode, legalEntityId: anchors.legalEntityId });
  if (options.authorize) await authorizeManage(ctx, anchors, template.dataClass);
  const generated = await generateFrom(ctx, {
    template,
    version,
    anchors,
    values: options.policy?.values({ type: template.typeCode, dataClass: template.dataClass, fields: version.fields }) ?? input.values ?? {},
    requireNonempty: options.policy?.requireNonempty ?? false,
    language: input.language?.trim() || 'pt-BR',
    ...(input.subject ? { subject: input.subject } : {}),
    ...(input.id ? { id: input.id } : {}),
  });
  await auditGenerated(ctx, generated, { anchors, templateVersionId: version.id });
  const [view] = await viewsOf(ctx, [generated.document]);
  return view!;
}

// ---------------------------------------------------------------------------------------------
// Queries

/** The Organization's templates by name (Organization settings). */
export const listTemplates = defineQuery('documents.templates', async (ctx, _input: Record<string, never>): Promise<TemplateView[]> => {
  checkSettings(ctx);
  const rows = await ctx.tx.select().from(documentTemplate)
    .where(eq(documentTemplate.organizationId, ctx.organization.id))
    .orderBy(asc(documentTemplate.name));
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  return rows.map(row => templateView(row, versions));
});

/** One template with every version, newest first (Organization settings). */
export const getTemplate = defineQuery('documents.template', async (ctx, input: { templateId: Id }): Promise<TemplateDetail> => {
  checkSettings(ctx);
  const [row] = await ctx.tx.select().from(documentTemplate)
    .where(and(eq(documentTemplate.organizationId, ctx.organization.id), eq(documentTemplate.id, input.templateId)));
  if (!row) throw templateNotFound();
  const versions = await versionsOf(ctx, [row.id]);
  return { ...templateView(row, versions), versions: versions.map(versionView) };
});

/** A published template an area may generate from, as `templatesOfType` lists it. */
export interface TemplateOfType {
  readonly templateId: Id;
  readonly code: string;
  readonly versionId: Id;
  /** The Merge Fields its current version names. */
  readonly fields: readonly string[];
}

/**
 * The published templates of a document type, by code, for an area that generates a Document of
 * that type itself (a Movement's contract amendment). Names and codes only: no Permission is
 * needed, and generating still goes through `generateDocument`.
 */
export const templatesOfType = defineQuery('documents.templatesOfType', async (ctx, input: { type: string }): Promise<TemplateOfType[]> => {
  const rows = await ctx.tx.select().from(documentTemplate)
    .where(and(eq(documentTemplate.organizationId, ctx.organization.id), eq(documentTemplate.typeCode, input.type)))
    .orderBy(asc(documentTemplate.code));
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  return rows.flatMap((row): TemplateOfType[] => {
    const current = versions.find(version => version.id === row.currentVersionId);
    return current ? [{ templateId: row.id, code: row.code, versionId: current.id, fields: current.fields }] : [];
  });
});
