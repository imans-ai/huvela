/**
 * Task Templates as immutable versions (ADR 0007).
 *
 * - `publishTemplateVersion`: the next version of a template, checked (`checkTemplate`). Publishing
 *   the definition already in force returns that version and records nothing, so an area may
 *   publish its template from code every time it starts a Checklist. Send the current number (0 for
 *   a new template) as the expected version when an administrator edits one.
 * - `listTemplates`: every template with its versions, newest first (the read-only list under
 *   Settings; the editor is left to the onboarding design session).
 *
 * Areas publish under their own Permissions; the module adds none to publishing.
 */
import { createHash } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import { exemptFromAudit, recordAuditEvent } from '../audit';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import { type TaskTemplateDefinition, checkTemplate } from './domain/checklist';
import { actorUserId, notFound, refuse, taskTemplateVersionKind } from './kinds';
import { recordEvidenceCheck } from './ports';
import { taskTemplateVersion } from './schema';

export type TemplateVersionRow = typeof taskTemplateVersion.$inferSelect;

/** A template's or a resolved definition's key: `<module>.<name>`. */
export const TEMPLATE_KEY = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_]*)+$/;

/** A canonical digest: keys sorted, empty values left out, so equal definitions hash alike. */
function hashOf(definition: TaskTemplateDefinition): string {
  const canonical = JSON.stringify(definition, (_key, item: unknown) => (
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).filter(([, inner]) => inner !== undefined && inner !== null).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item
  ));
  return createHash('sha256').update(canonical).digest('hex');
}

/** One version of a template, as published. */
export interface TemplateVersionView {
  readonly id: Id;
  readonly key: string;
  readonly number: number;
  readonly name: string;
  readonly nameKey: string | null;
  readonly definition: TaskTemplateDefinition;
  readonly note: string | null;
  readonly publishedAt: Instant;
}

const viewOf = (row: TemplateVersionRow): TemplateVersionView => ({
  id: row.id,
  key: row.templateKey,
  number: row.number,
  name: row.name,
  nameKey: row.nameKey,
  definition: row.definition,
  note: row.note,
  publishedAt: row.createdAt,
});

export interface PublishTemplateInput {
  /** `<module>.<name>`: `people.onboarding`. */
  readonly key: string;
  readonly name: string;
  readonly nameKey?: string | null;
  readonly definition: TaskTemplateDefinition;
  readonly note?: string | null;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

/** A version by id, or `not_found`. */
export async function loadTemplateVersion(ctx: OperationContext, id: Id): Promise<TemplateVersionRow> {
  const [row] = await ctx.tx.select().from(taskTemplateVersion)
    .where(and(eq(taskTemplateVersion.organizationId, ctx.organization.id), eq(taskTemplateVersion.id, id)));
  if (!row) throw notFound('task_template_version');
  return row;
}

/**
 * Publishes the next version of a template; the same definition as the version in force returns it
 * unchanged. A published version never changes, and a Checklist keeps the version it started from.
 */
export const publishTemplateVersion = defineCommand('tasks.publishTemplate', async (ctx, input: PublishTemplateInput): Promise<TemplateVersionView & { readonly status: 'published' | 'unchanged' }> => {
  if (!TEMPLATE_KEY.test(input.key)) throw refuse('invalid_input', 'template_key', 'key');
  const name = input.name.trim();
  if (!name) throw refuse('invalid_input', 'template_name_required', 'name');
  const problem = checkTemplate(input.definition)[0];
  if (problem) throw refuse('invalid_input', `template.${problem.rule}`, ['definition', ...problem.path].join('.'));
  input.definition.items.forEach((item, index) => {
    if (item.evidence.kind === 'record' && !recordEvidenceCheck(item.evidence.recordKind)) {
      throw refuse('invalid_input', 'record_kind_unregistered', `definition.items.${index}.evidence.recordKind`);
    }
  });
  const [latest] = await ctx.tx.select().from(taskTemplateVersion)
    .where(and(eq(taskTemplateVersion.organizationId, ctx.organization.id), eq(taskTemplateVersion.templateKey, input.key)))
    .orderBy(desc(taskTemplateVersion.number))
    .limit(1)
    .for('update');
  const hash = hashOf(input.definition);
  ctx.expectVersion(latest?.number ?? 0);
  if (latest && latest.definitionHash === hash && latest.name === name && latest.nameKey === (input.nameKey ?? null)) {
    // Nothing changes, so nothing is audited here; inside an area's command, the area's own event stands.
    if (ctx.operation === 'tasks.publishTemplate') exemptFromAudit(ctx, { reason: 'The template version in force was published again' });
    return { ...viewOf(latest), status: 'unchanged' };
  }
  const [row] = await ctx.tx.insert(taskTemplateVersion).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    templateKey: input.key,
    number: (latest?.number ?? 0) + 1,
    name,
    nameKey: input.nameKey ?? null,
    definition: input.definition,
    definitionHash: hash,
    note: input.note?.trim() || null,
    publishedBy: actorUserId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'tasks.task_template_version.published',
    subject: { kind: taskTemplateVersionKind, id: row!.id },
    changes: [{ table: taskTemplateVersion, id: row!.id, fields: [taskTemplateVersion.templateKey, taskTemplateVersion.number, taskTemplateVersion.definition] }],
  });
  return { ...viewOf(row!), status: 'published' };
});

/** A template with every version, newest first. */
export interface TemplateView {
  readonly key: string;
  readonly latest: TemplateVersionView;
  readonly versions: readonly { readonly id: Id; readonly number: number; readonly publishedAt: Instant; readonly note: string | null }[];
}

/** Every template of the Organization with its versions, by key. */
export const listTemplates = defineQuery('tasks.templates', async (ctx, _input: Record<string, never>): Promise<TemplateView[]> => {
  const rows = await ctx.tx.select().from(taskTemplateVersion)
    .where(eq(taskTemplateVersion.organizationId, ctx.organization.id))
    .orderBy(asc(taskTemplateVersion.templateKey), desc(taskTemplateVersion.number));
  const byKey = new Map<string, TemplateVersionRow[]>();
  for (const row of rows) byKey.set(row.templateKey, [...(byKey.get(row.templateKey) ?? []), row]);
  return [...byKey.entries()].map(([key, versions]) => ({
    key,
    latest: viewOf(versions[0]!),
    versions: versions.map(row => ({ id: row.id, number: row.number, publishedAt: row.createdAt, note: row.note })),
  }));
});
