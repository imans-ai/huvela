/**
 * Reply Templates: a Desk's ready texts per data locale. They belong to the Desk's leads and
 * agents, not to `huvela.services.configure`; a template inserts text into a Reply and changes no
 * state.
 *
 * - `saveReplyTemplate(ctx, { deskKey, key, locale, title, body, retired? })`: creates or
 *   overwrites one (send the version you read); the body may use `{person_name}`, `{protocol}`,
 *   `{service}` and `{agent_name}` and nothing else.
 * - `replyTemplates(ctx, { deskKey? })`: the Desks the viewer answers and the templates of one of
 *   them (the first by default), retired ones included, for the templates page.
 * - `replyTemplatesFor(ctx, { requestId })`: for an agent who reads the request, the Desk's
 *   templates in use, each with its text filled for this request, the Organization's data locale
 *   first.
 *
 * Who answers a Desk: one of its leads, a member of its list, or (a Desk without a list) a holder of
 * one of its Access Profiles over some Legal Entity of the Organization; always with
 * `huvela.services.handle`.
 */
import { and, asc, eq } from 'drizzle-orm';
import { linkedPersonOf, profileHolders } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { listLegalEntities } from '../../../kernel/structure';
import { dataLocale } from '../offer/catalog';
import { notFound as requestNotFound } from '../requests/errors';
import { agentReach } from '../requests/keys';
import { labelsOf, namesOf } from '../requests/lenses';
import { servicesRequest } from '../requests/schema';
import { type DeskRow, deskByKey, findDesk } from './desks';
import { type TemplateLocale, checkTemplate, isTemplateProblem, renderTemplate } from './domain/reply-template';
import { noPermission, notFound } from './errors';
import { SERVICES_HANDLE, deskKind } from './kinds';
import { servicesDesk, servicesReplyTemplate } from './schema';
import { refuseWork } from './worklist-errors';

export type ReplyTemplateRow = typeof servicesReplyTemplate.$inferSelect;

export interface ReplyTemplateView {
  readonly key: string;
  readonly locale: TemplateLocale;
  readonly title: string;
  readonly body: string;
  readonly retired: boolean;
  readonly version: number;
}

export interface SaveReplyTemplateInput {
  readonly deskKey: string;
  readonly key: string;
  readonly locale: string;
  readonly title: string;
  readonly body: string;
  readonly retired?: boolean;
}

const viewOf = (row: ReplyTemplateRow): ReplyTemplateView => ({ key: row.key, locale: row.locale, title: row.title, body: row.body, retired: row.retired, version: row.version });

/** Whether the viewer answers the Desk (see the module's comment). */
async function answersDesk(ctx: OperationContext, desk: DeskRow, me: Id | null, entities: () => Promise<readonly Id[]>): Promise<boolean> {
  if (!ctx.can(SERVICES_HANDLE) || me === null) return false;
  if (desk.leadPersonIds.includes(me)) return true;
  if (desk.memberPersonIds !== null) return desk.memberPersonIds.includes(me);
  for (const profile of desk.profileKeys) {
    for (const legalEntityId of await entities()) {
      if ((await profileHolders(ctx, { profile, subjects: [{ legalEntityId }] })).some(holder => holder.personId === me)) return true;
    }
  }
  return false;
}

function entitiesOnce(ctx: OperationContext): () => Promise<readonly Id[]> {
  let found: Promise<readonly Id[]> | null = null;
  return () => {
    found ??= listLegalEntities(ctx, {}).then(items => items.map(item => item.id));
    return found;
  };
}

/** Writes a template without the check of who answers the Desk; the command and the demo come here. */
export async function writeReplyTemplate(ctx: CommandContext, desk: DeskRow, input: Omit<SaveReplyTemplateInput, 'deskKey'>): Promise<ReplyTemplateRow> {
  const checked = checkTemplate(input);
  if (isTemplateProblem(checked)) throw refuseWork('invalid_input', checked.rule, checked.field, checked.params ?? {});
  const table = servicesReplyTemplate;
  const [existing] = await ctx.tx.select().from(table)
    .where(and(eq(table.organizationId, ctx.organization.id), eq(table.deskId, desk.id), eq(table.key, checked.key), eq(table.locale, checked.locale)))
    .for('update');
  const values = { title: checked.title, body: checked.body, retired: checked.retired };
  // A template not written yet is at version 0.
  ctx.expectVersion(existing?.version ?? 0);
  if (existing) {
    const [row] = await ctx.tx.update(table).set({ ...values, version: existing.version + 1 })
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, existing.id)))
      .returning();
    await recordAuditEvent(ctx, {
      action: 'services.reply_template.saved',
      subject: { kind: deskKind, id: desk.id },
      changes: [{
        table,
        id: existing.id,
        fields: [
          { column: table.title, from: existing.title, to: values.title },
          { column: table.body, from: existing.body, to: values.body },
          { column: table.retired, from: existing.retired, to: values.retired },
        ],
      }],
    });
    return row!;
  }
  const [row] = await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, deskId: desk.id, key: checked.key, locale: checked.locale, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: 'services.reply_template.saved',
    subject: { kind: deskKind, id: desk.id },
    changes: [{ table, id: row!.id, fields: [table.key, table.locale, table.title, table.body, table.retired] }],
  });
  return row!;
}

/** Creates or overwrites one of a Desk's Reply Templates. */
export const saveReplyTemplate = defineCommand('services.saveReplyTemplate', async (ctx, input: SaveReplyTemplateInput): Promise<ReplyTemplateView> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const desk = await deskByKey(ctx, input.deskKey, { lock: true });
  if (!desk || !(await answersDesk(ctx, desk, await linkedPersonOf(ctx), entitiesOnce(ctx)))) throw notFound('desk');
  return viewOf(await writeReplyTemplate(ctx, desk, input));
});

/** The Desks the viewer answers, and the templates of one of them. */
export const replyTemplates = defineQuery('services.replyTemplates', async (ctx, input: { deskKey?: string | null }): Promise<{
  readonly desks: readonly { readonly key: string; readonly name: string }[];
  readonly deskKey: string | null;
  readonly items: readonly ReplyTemplateView[];
}> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const me = await linkedPersonOf(ctx);
  const entities = entitiesOnce(ctx);
  const all = await ctx.tx.select().from(servicesDesk).where(eq(servicesDesk.organizationId, ctx.organization.id)).orderBy(servicesDesk.key);
  const mine: DeskRow[] = [];
  for (const desk of all) {
    if (await answersDesk(ctx, desk, me, entities)) mine.push(desk);
  }
  const chosen = input.deskKey ? mine.find(desk => desk.key === input.deskKey) : mine[0];
  if (input.deskKey && !chosen) throw notFound('desk');
  const items = chosen
    ? await ctx.tx.select().from(servicesReplyTemplate)
        .where(and(eq(servicesReplyTemplate.organizationId, ctx.organization.id), eq(servicesReplyTemplate.deskId, chosen.id)))
        .orderBy(asc(servicesReplyTemplate.retired), asc(servicesReplyTemplate.key), asc(servicesReplyTemplate.locale))
    : [];
  return { desks: mine.map(desk => ({ key: desk.key, name: desk.name })), deskKey: chosen?.key ?? null, items: items.map(viewOf) };
});

export interface FilledTemplate {
  readonly key: string;
  readonly locale: TemplateLocale;
  readonly title: string;
  /** The body with this request's fields filled, ready to insert. */
  readonly text: string;
}

/** The templates of the request's Desk in use, filled for the request, for an agent who reads it. */
export const replyTemplatesFor = defineQuery('services.replyTemplatesFor', async (ctx, input: { requestId: Id }): Promise<{ readonly items: readonly FilledTemplate[] }> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const [row] = await ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, input.requestId)));
  if (!row || !(await agentReach(ctx, [row])).has(row.id)) throw requestNotFound();
  const desk = await findDesk(ctx, row.deskId);
  const templates = await ctx.tx.select().from(servicesReplyTemplate)
    .where(and(eq(servicesReplyTemplate.organizationId, ctx.organization.id), eq(servicesReplyTemplate.deskId, desk.id), eq(servicesReplyTemplate.retired, false)))
    .orderBy(asc(servicesReplyTemplate.title), asc(servicesReplyTemplate.locale));
  const me = await linkedPersonOf(ctx);
  const names = await namesOf(ctx, [row.requesterPersonId, me]);
  const labels = (await labelsOf(ctx, [row.serviceId])).get(row.serviceId) ?? {};
  const locale = dataLocale(ctx);
  const items = templates.map(template => ({
    key: template.key,
    locale: template.locale,
    title: template.title,
    text: renderTemplate(template.body, {
      person_name: names.get(row.requesterPersonId) ?? '',
      protocol: row.protocol,
      service: labels[template.locale] ?? labels[locale] ?? labels['pt-br'] ?? '',
      agent_name: me ? names.get(me) ?? '' : '',
    }),
  }));
  return { items: [...items.filter(item => item.locale === locale), ...items.filter(item => item.locale !== locale)] };
});
