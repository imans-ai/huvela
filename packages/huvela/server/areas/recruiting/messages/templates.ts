/**
 * Message Templates: a kind and a name, and immutable versions holding a locale, a subject and a
 * body over the closed merge fields. Saving new text adds a version; renaming or retiring changes
 * the template only. `huvela.recruiting.configure`; no settings screen edits them: the group ships
 * the command, the read and starter templates.
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { actorId, groupErrors, text } from '../configuration/errors';
import { PARTICIPATE, RECRUITING_CONFIGURE, RECRUITING_MANAGE } from '../configuration/kinds';
import { MESSAGE_KINDS, MESSAGE_LIMITS, MESSAGE_LOCALES, type MessageKind, type MessageLocale, unknownFields } from './domain/render';
import { messageTemplateKind } from './kinds';
import { recruitingMessageTemplate, recruitingMessageTemplateVersion } from './schema';

const { refuse, notFound, noPermission } = groupErrors('messages');

export interface MessageTemplateInput {
  /** Absent: a new template. */
  readonly id?: Id | null;
  readonly kind?: MessageKind | null;
  readonly name?: string | null;
  readonly active?: boolean;
  /** New text: a new version. Absent: the text stays as it is. */
  readonly locale?: MessageLocale | null;
  readonly subject?: string | null;
  readonly body?: string | null;
}

export interface MessageTemplateView {
  readonly id: Id;
  readonly kind: MessageKind;
  readonly name: string;
  readonly active: boolean;
  readonly current: { readonly id: Id; readonly number: number; readonly locale: MessageLocale; readonly subject: string; readonly body: string };
  readonly version: number;
}

type TemplateRow = typeof recruitingMessageTemplate.$inferSelect;
type VersionRow = typeof recruitingMessageTemplateVersion.$inferSelect;

function checkText(input: MessageTemplateInput): { locale: MessageLocale; subject: string; body: string } {
  const subject = text(input.subject);
  const body = text(input.body);
  if (!input.locale || !(MESSAGE_LOCALES as readonly string[]).includes(input.locale)) throw refuse('invalid_input', 'locale_required', ['locale']);
  if (subject === null) throw refuse('invalid_input', 'subject_required', ['subject']);
  if (subject.length > MESSAGE_LIMITS.subject) throw refuse('invalid_input', 'subject_too_long', ['subject']);
  if (body === null) throw refuse('invalid_input', 'body_required', ['body']);
  if (body.length > MESSAGE_LIMITS.body) throw refuse('invalid_input', 'body_too_long', ['body']);
  for (const [field, value] of [['subject', subject], ['body', body]] as const) {
    const unknown = unknownFields(value);
    if (unknown.length > 0) throw refuse('invalid_input', 'unknown_merge_field', [field], { field: unknown[0]! });
  }
  return { locale: input.locale, subject, body };
}

/** The templates of some ids with their newest versions. */
export async function templateViews(ctx: OperationContext, rows: readonly TemplateRow[]): Promise<MessageTemplateView[]> {
  if (rows.length === 0) return [];
  const versions = await ctx.tx.select().from(recruitingMessageTemplateVersion)
    .where(and(eq(recruitingMessageTemplateVersion.organizationId, ctx.organization.id), inArray(recruitingMessageTemplateVersion.templateId, rows.map(row => row.id))))
    .orderBy(desc(recruitingMessageTemplateVersion.number));
  return rows.flatMap((row) => {
    const current = versions.find(version => version.templateId === row.id);
    if (!current) return [];
    return [{
      id: row.id,
      kind: row.kind,
      name: row.name,
      active: row.active,
      current: { id: current.id, number: current.number, locale: current.locale, subject: current.subject, body: current.body },
      version: row.version,
    }];
  });
}

async function addVersion(ctx: CommandContext, templateId: Id, number: number, content: { locale: MessageLocale; subject: string; body: string }): Promise<VersionRow> {
  const [row] = await ctx.tx.insert(recruitingMessageTemplateVersion).values({ organizationId: ctx.organization.id, templateId, number, ...content, createdBy: actorId(ctx) }).returning();
  return row!;
}

/** Writes a template with its audit event; the command and the defaults come here. */
export async function writeMessageTemplate(ctx: CommandContext, input: MessageTemplateInput, options: { id?: Id } = {}): Promise<MessageTemplateView> {
  const of = ctx.organization.id;
  const name = text(input.name);
  if (name !== null && name.length > MESSAGE_LIMITS.name) throw refuse('invalid_input', 'name_too_long', ['name']);
  if (input.id) {
    const [existing] = await ctx.tx.select().from(recruitingMessageTemplate)
      .where(and(eq(recruitingMessageTemplate.organizationId, of), eq(recruitingMessageTemplate.id, input.id))).for('update');
    if (!existing) throw notFound('message_template');
    ctx.expectVersion(existing.version);
    if (input.kind && input.kind !== existing.kind) throw refuse('domain_rule_violated', 'template_kind_fixed', ['kind']);
    const newText = input.body !== undefined || input.subject !== undefined || input.locale !== undefined;
    const latest = newText ? existing.latest + 1 : existing.latest;
    if (newText) await addVersion(ctx, existing.id, latest, checkText(input));
    const [row] = await ctx.tx.update(recruitingMessageTemplate).set({
      name: name ?? existing.name,
      active: input.active ?? existing.active,
      latest,
      version: existing.version + 1,
    }).where(and(eq(recruitingMessageTemplate.organizationId, of), eq(recruitingMessageTemplate.id, existing.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'recruiting.message_template.changed',
      subject: { kind: messageTemplateKind, id: existing.id },
      changes: [{
        table: recruitingMessageTemplate,
        id: existing.id,
        fields: [
          { column: recruitingMessageTemplate.name, from: existing.name, to: row!.name },
          { column: recruitingMessageTemplate.active, from: existing.active, to: row!.active },
          { column: recruitingMessageTemplate.latest, from: existing.latest, to: latest },
        ],
      }],
    });
    return (await templateViews(ctx, [row!]))[0]!;
  }
  if (!input.kind || !(MESSAGE_KINDS as readonly string[]).includes(input.kind)) throw refuse('invalid_input', 'kind_required', ['kind']);
  if (name === null) throw refuse('invalid_input', 'name_required', ['name']);
  const content = checkText(input);
  const [row] = await ctx.tx.insert(recruitingMessageTemplate).values({
    ...(options.id ? { id: options.id } : {}),
    organizationId: of,
    kind: input.kind,
    name,
    active: input.active ?? true,
  }).returning();
  const version = await addVersion(ctx, row!.id, 1, content);
  await recordAuditEvent(ctx, {
    action: 'recruiting.message_template.created',
    subject: { kind: messageTemplateKind, id: row!.id },
    changes: [
      { table: recruitingMessageTemplate, id: row!.id, fields: [{ column: recruitingMessageTemplate.kind, to: input.kind }, { column: recruitingMessageTemplate.name, to: name }] },
      { table: recruitingMessageTemplateVersion, id: version.id, fields: [recruitingMessageTemplateVersion.number, recruitingMessageTemplateVersion.body] },
    ],
  });
  return (await templateViews(ctx, [row!]))[0]!;
}

/** Adds a Message Template, renames or retires one, or gives it new text as a new version (`huvela.recruiting.configure`). */
export const saveMessageTemplate = defineCommand('recruiting.saveMessageTemplate', async (ctx, input: MessageTemplateInput): Promise<MessageTemplateView> => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return writeMessageTemplate(ctx, input);
});

/** The Message Templates, active ones first, by kind and name: for the composer (recruiters) and the settings. */
export const messageTemplates = defineQuery('recruiting.messageTemplates', async (ctx, input: { kind?: MessageKind | null; activeOnly?: boolean }): Promise<MessageTemplateView[]> => {
  if (!ctx.can(RECRUITING_MANAGE) && !ctx.can(RECRUITING_CONFIGURE) && !ctx.can(PARTICIPATE)) throw noPermission(RECRUITING_MANAGE);
  const rows = await ctx.tx.select().from(recruitingMessageTemplate).where(and(
    eq(recruitingMessageTemplate.organizationId, ctx.organization.id),
    input.kind ? eq(recruitingMessageTemplate.kind, input.kind) : undefined,
    input.activeOnly ? eq(recruitingMessageTemplate.active, true) : undefined,
  )).orderBy(desc(recruitingMessageTemplate.active), asc(recruitingMessageTemplate.kind), asc(recruitingMessageTemplate.name));
  return templateViews(ctx, rows);
});
