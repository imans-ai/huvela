/**
 * Desk Services (ADR 0090, ADR 0091), under `huvela.services.configure`:
 *
 * - `saveServiceDraft(ctx, { key, terms })`: creates a Desk Service (`services.<code>`) or writes the
 *   terms its next version will have: the form (text and choice items), the Data Class,
 *   `restricted`, the openers, `subjectSees`, `managerSees`, approval before work and the Actor
 *   Stages. Nothing a request pinned changes.
 * - `setServiceSettings(ctx, { key, labels?, summaries?, keywords?, category?, deskKey?, order?,
 *   featured?, audience? })`: the live settings (send the version you read).
 * - `publishService(ctx, { key })`: the draft becomes an immutable Service Version, with its form
 *   published on the questionnaire engine (one Questionnaire per version) and a standing identified
 *   Collection of the version's Data Class. New requests pin it; old ones keep theirs. Refused: a
 *   manager's status view unless the class is `employment` and not restricted, a manager's request
 *   on a report's behalf on a restricted Service, a restricted Service on a Desk without a member
 *   list, a Service with no label or no Desk.
 * - `retireService(ctx, { key, reason })`: out of the catalogue; open requests go on. "Talk to HR"
 *   cannot be retired.
 * - `deskServiceSettings(ctx, {})`: every Desk Service with its settings, draft and current terms.
 *
 * For the other groups: `findDeskService`, `findVersion`, `deskServiceEntries` (what the catalogue
 * lists) and the writers the defaults and the demo use.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type AudienceDescription, audienceMatches, defineAudience, describeAudience } from '../../../kernel/audience';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { openCollection, publishQuestionnaire } from '../../../kernel/questionnaire';
import type { LocalDate } from '../../../kernel/time';
import { type DeskRow, deskByKey, desksByIds, findDesk } from '../desk/desks';
import { noPermission, notFound, refuse } from '../desk/errors';
import { SERVICES_HANDLE } from '../desk/kinds';
import type { ServiceCategory, ServiceLabels } from './domain/catalog';
import {
  DESK_SERVICE_PREFIX, MAX_SERVICE_ORDER, type ServiceTerms, catalogueOpeners, checkSettings, checkTerms, isDeskServiceKey, isTermsProblem, publicationProblems,
  questionnaireDefinition,
} from './domain/desk-service';
import { SERVICES_CONFIGURE, deskServiceKind } from './kinds';
import { type DeskServiceState, servicesDeskService, servicesServiceVersion } from './schema';

export type DeskServiceRow = typeof servicesDeskService.$inferSelect;
export type ServiceVersionRow = typeof servicesServiceVersion.$inferSelect;

export interface SaveServiceDraftInput {
  readonly key: string;
  readonly terms: unknown;
}

export interface ServiceSettingsInput {
  readonly key: string;
  readonly labels?: Readonly<Record<string, unknown>>;
  readonly summaries?: Readonly<Record<string, unknown>> | null;
  readonly keywords?: Readonly<Record<string, unknown>> | null;
  readonly category?: string | null;
  readonly deskKey?: string | null;
  readonly order?: number | null;
  readonly featured?: boolean;
  /** An Audience definition that narrows; `null` removes it; absent keeps it. */
  readonly audience?: unknown;
}

export interface DeskServiceView {
  readonly key: string;
  readonly state: DeskServiceState;
  readonly retirable: boolean;
  readonly labels: ServiceLabels;
  readonly summaries: ServiceLabels;
  readonly keywords: DeskServiceRow['keywords'];
  readonly category: ServiceCategory;
  readonly deskKey: string | null;
  readonly order: number | null;
  readonly featured: boolean;
  readonly audience: AudienceDescription | null;
  readonly draft: ServiceTerms | null;
  readonly current: { readonly number: number; readonly terms: ServiceTerms } | null;
  readonly version: number;
}

const where = (ctx: OperationContext, ...conditions: Parameters<typeof and>) => and(eq(servicesDeskService.organizationId, ctx.organization.id), ...conditions);

const checkKey = (key: string): void => {
  if (!isDeskServiceKey(key)) throw refuse('invalid_input', 'service_key', ['key']);
};

export async function findDeskService(ctx: OperationContext, key: string, options: { lock?: boolean } = {}): Promise<DeskServiceRow | null> {
  if (!isDeskServiceKey(key)) return null;
  const query = ctx.tx.select().from(servicesDeskService).where(where(ctx, eq(servicesDeskService.key, key)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function findVersion(ctx: OperationContext, id: Id): Promise<ServiceVersionRow> {
  const [row] = await ctx.tx.select().from(servicesServiceVersion)
    .where(and(eq(servicesServiceVersion.organizationId, ctx.organization.id), eq(servicesServiceVersion.id, id)));
  if (!row) throw notFound('service');
  return row;
}

function cleanTerms(input: unknown): ServiceTerms {
  const terms = checkTerms(input);
  if (isTermsProblem(terms)) throw refuse('invalid_input', terms.rule, ['terms', ...terms.field], terms.params ?? {});
  return terms;
}

/** Writes a draft without the Permission check; the command, the defaults and the demo come here. */
export async function writeServiceDraft(ctx: CommandContext, input: SaveServiceDraftInput & { retirable?: boolean; last?: boolean }): Promise<DeskServiceRow> {
  checkKey(input.key);
  const terms = cleanTerms(input.terms);
  const existing = await findDeskService(ctx, input.key, { lock: true });
  const table = servicesDeskService;
  if (existing) {
    ctx.expectVersion(existing.version);
    if (existing.state === 'retired') throw refuse('domain_rule_violated', 'service_retired');
    const [row] = await ctx.tx.update(table).set({ draftTerms: terms, version: existing.version + 1 }).where(where(ctx, eq(table.id, existing.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'services.desk_service.drafted',
      subject: { kind: deskServiceKind, id: existing.id },
      changes: [{ table, id: existing.id, fields: [{ column: table.draftTerms, from: JSON.stringify(existing.draftTerms), to: JSON.stringify(terms) }] }],
    });
    return row!;
  }
  const [row] = await ctx.tx.insert(table).values({
    organizationId: ctx.organization.id,
    key: input.key,
    draftTerms: terms,
    retirable: input.retirable ?? true,
    last: input.last ?? false,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'services.desk_service.drafted',
    subject: { kind: deskServiceKind, id: row!.id },
    changes: [{ table, id: row!.id, fields: [{ column: table.key, to: input.key }, { column: table.draftTerms, to: JSON.stringify(terms) }] }],
  });
  return row!;
}

function checkOrder(order: number | null | undefined): number | null {
  if (order === null || order === undefined) return null;
  if (!Number.isInteger(order) || order < 0 || order > MAX_SERVICE_ORDER) throw refuse('invalid_input', 'order_out_of_range', ['order'], { max: MAX_SERVICE_ORDER });
  return order;
}

/** The current terms of a Service, if it was ever published. */
async function currentTerms(ctx: OperationContext, row: DeskServiceRow): Promise<ServiceTerms | null> {
  return row.currentVersionId ? (await findVersion(ctx, row.currentVersionId)).terms : null;
}

/** Writes the live settings without the Permission check. */
export async function writeServiceSettings(ctx: CommandContext, input: ServiceSettingsInput): Promise<DeskServiceRow> {
  checkKey(input.key);
  const existing = await findDeskService(ctx, input.key, { lock: true });
  if (!existing) throw notFound('service');
  ctx.expectVersion(existing.version);
  const settings = checkSettings({ labels: input.labels ?? {}, summaries: input.summaries, keywords: input.keywords, category: input.category });
  if (isTermsProblem(settings)) throw refuse('invalid_input', settings.rule, settings.field, settings.params ?? {});
  let desk: DeskRow | null = null;
  if (input.deskKey) {
    desk = await deskByKey(ctx, input.deskKey);
    if (!desk) throw refuse('invalid_input', 'unknown_desk', ['deskKey']);
  }
  const current = await currentTerms(ctx, existing);
  if (current?.restricted && desk && desk.memberPersonIds === null) throw refuse('domain_rule_violated', 'restricted_needs_member_list', ['deskKey']);
  const audienceVersionId = input.audience === undefined
    ? existing.audienceVersionId
    : input.audience === null
      ? null
      : (await defineAudience(ctx, { definition: input.audience, owner: 'services' })).version;
  const values = {
    labels: settings.labels,
    summaries: settings.summaries,
    keywords: settings.keywords,
    category: settings.category,
    deskId: desk?.id ?? null,
    sortOrder: checkOrder(input.order),
    featured: input.featured ?? false,
    audienceVersionId,
  };
  const table = servicesDeskService;
  const [row] = await ctx.tx.update(table).set({ ...values, version: existing.version + 1 }).where(where(ctx, eq(table.id, existing.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'services.desk_service.settings_changed',
    subject: { kind: deskServiceKind, id: existing.id },
    changes: [{
      table,
      id: existing.id,
      fields: [
        { column: table.labels, from: JSON.stringify(existing.labels), to: JSON.stringify(values.labels) },
        { column: table.summaries, from: JSON.stringify(existing.summaries), to: JSON.stringify(values.summaries) },
        { column: table.keywords, from: JSON.stringify(existing.keywords), to: JSON.stringify(values.keywords) },
        { column: table.category, from: existing.category, to: values.category },
        { column: table.deskId, from: existing.deskId, to: values.deskId },
        { column: table.sortOrder, from: existing.sortOrder, to: values.sortOrder },
        { column: table.featured, from: existing.featured, to: values.featured },
        { column: table.audienceVersionId, from: existing.audienceVersionId, to: values.audienceVersionId },
      ],
    }],
  });
  return row!;
}

/** Publishes the draft as the next Service Version, without the Permission check. */
export async function writePublish(ctx: CommandContext, input: { key: string }): Promise<{ row: DeskServiceRow; version: ServiceVersionRow }> {
  checkKey(input.key);
  const existing = await findDeskService(ctx, input.key, { lock: true });
  if (!existing) throw notFound('service');
  ctx.expectVersion(existing.version);
  if (existing.state === 'retired') throw refuse('domain_rule_violated', 'service_retired');
  if (!existing.draftTerms) throw refuse('domain_rule_violated', 'nothing_to_publish');
  const terms = cleanTerms(existing.draftTerms);
  const desk = existing.deskId ? await findDesk(ctx, existing.deskId) : null;
  const problem = publicationProblems(terms, { labels: existing.labels, desk: desk ? { hasMemberList: desk.memberPersonIds !== null } : null });
  if (problem) throw refuse('domain_rule_violated', problem.rule, problem.field, problem.params ?? {});
  const number = existing.currentVersionNumber + 1;
  const code = existing.key.slice(DESK_SERVICE_PREFIX.length);
  const published = await publishQuestionnaire(ctx, { definition: questionnaireDefinition(code, number, existing.labels, terms.form) });
  const collection = await openCollection(ctx, {
    versionId: published.versionId,
    identityMode: 'identified',
    dataClass: terms.dataClass,
    onBehalfCapability: SERVICES_HANDLE,
  });
  const [version] = await ctx.tx.insert(servicesServiceVersion).values({
    organizationId: ctx.organization.id,
    serviceId: existing.id,
    number,
    terms,
    dataClass: terms.dataClass,
    restricted: terms.restricted,
    questionnaireVersionId: published.versionId,
    collectionId: collection.id,
    publishedAt: ctx.clock.now(),
    publishedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
  }).returning();
  const table = servicesDeskService;
  const [row] = await ctx.tx.update(table)
    .set({ state: 'published', currentVersionId: version!.id, currentVersionNumber: number, draftTerms: null, version: existing.version + 1 })
    .where(where(ctx, eq(table.id, existing.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'services.desk_service.published',
    subject: { kind: deskServiceKind, id: existing.id },
    changes: [
      { table, id: existing.id, fields: [{ column: table.state, from: existing.state, to: 'published' }, { column: table.currentVersionNumber, from: existing.currentVersionNumber, to: number }] },
      { table: servicesServiceVersion, id: version!.id, fields: [servicesServiceVersion.number, servicesServiceVersion.dataClass, servicesServiceVersion.restricted] },
    ],
  });
  return { row: row!, version: version! };
}

/** Retires a Desk Service without the Permission check. */
export async function writeRetire(ctx: CommandContext, input: { key: string; reason: string }): Promise<DeskServiceRow> {
  checkKey(input.key);
  const existing = await findDeskService(ctx, input.key, { lock: true });
  if (!existing) throw notFound('service');
  ctx.expectVersion(existing.version);
  if (!existing.retirable) throw refuse('domain_rule_violated', 'not_retirable');
  if (existing.state === 'retired') throw refuse('domain_rule_violated', 'service_retired');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason === '') throw refuse('invalid_input', 'reason_required', ['reason']);
  const table = servicesDeskService;
  const [row] = await ctx.tx.update(table)
    .set({ state: 'retired', retiredAt: ctx.clock.now(), retireReason: reason, version: existing.version + 1 })
    .where(where(ctx, eq(table.id, existing.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'services.desk_service.retired',
    subject: { kind: deskServiceKind, id: existing.id },
    reason,
    changes: [{ table, id: existing.id, fields: [{ column: table.state, from: existing.state, to: 'retired' }] }],
  });
  return row!;
}

async function viewsOf(ctx: OperationContext, rows: readonly DeskServiceRow[]): Promise<DeskServiceView[]> {
  const desks = await desksByIds(ctx, rows.flatMap(row => (row.deskId ? [row.deskId] : [])));
  const views: DeskServiceView[] = [];
  for (const row of rows) {
    const current = row.currentVersionId ? await findVersion(ctx, row.currentVersionId) : null;
    views.push({
      key: row.key,
      state: row.state,
      retirable: row.retirable,
      labels: row.labels,
      summaries: row.summaries,
      keywords: row.keywords,
      category: row.category,
      deskKey: row.deskId ? desks.get(row.deskId)?.key ?? null : null,
      order: row.sortOrder,
      featured: row.featured,
      audience: row.audienceVersionId ? await describeAudience(ctx, { version: row.audienceVersionId }) : null,
      draft: row.draftTerms,
      current: current ? { number: current.number, terms: current.terms } : null,
      version: row.version,
    });
  }
  return views;
}

const configure = (ctx: OperationContext) => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
};

/** Creates a Desk Service or writes the terms of its next version. */
export const saveServiceDraft = defineCommand('services.saveServiceDraft', async (ctx, input: SaveServiceDraftInput): Promise<DeskServiceView> => {
  configure(ctx);
  const [view] = await viewsOf(ctx, [await writeServiceDraft(ctx, input)]);
  return view!;
});

/** Writes a Desk Service's live settings. */
export const setServiceSettings = defineCommand('services.setServiceSettings', async (ctx, input: ServiceSettingsInput): Promise<DeskServiceView> => {
  configure(ctx);
  const [view] = await viewsOf(ctx, [await writeServiceSettings(ctx, input)]);
  return view!;
});

/** Publishes the draft terms as the next Service Version. */
export const publishService = defineCommand('services.publishService', async (ctx, input: { key: string }): Promise<DeskServiceView> => {
  configure(ctx);
  const [view] = await viewsOf(ctx, [(await writePublish(ctx, input)).row]);
  return view!;
});

/** Takes a Desk Service out of the catalogue. */
export const retireService = defineCommand('services.retireService', async (ctx, input: { key: string; reason: string }): Promise<DeskServiceView> => {
  configure(ctx);
  const [view] = await viewsOf(ctx, [await writeRetire(ctx, input)]);
  return view!;
});

/** Every Desk Service, "Talk to HR" last. */
export const deskServiceSettings = defineQuery('services.deskServiceSettings', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly DeskServiceView[] }> => {
  configure(ctx);
  const rows = await ctx.tx.select().from(servicesDeskService).where(where(ctx)).orderBy(servicesDeskService.last, servicesDeskService.key);
  return { items: await viewsOf(ctx, rows) };
});

/** A published Desk Service as the catalogue lists it. */
export interface DeskServiceEntry {
  readonly row: DeskServiceRow;
  readonly version: ServiceVersionRow;
}

/**
 * The published Desk Services the viewer may open from the catalogue: open for their Actor Stage,
 * with an opener they are (themself, or a manager about or for a report when they manage someone),
 * and addressed by the Service's Audience if it has one. Agents' own openers are not the
 * catalogue's.
 */
export async function deskServiceEntries(
  ctx: OperationContext,
  viewer: { readonly personId: Id; readonly stage: 'pre_hire' | 'worker' | 'former' | null; readonly manages: boolean; readonly asked: Id | null; readonly on: LocalDate },
): Promise<DeskServiceEntry[]> {
  const rows = await ctx.tx.select().from(servicesDeskService).where(where(ctx, eq(servicesDeskService.state, 'published')));
  const entries: DeskServiceEntry[] = [];
  for (const row of rows) {
    if (!row.currentVersionId) continue;
    const version = await findVersion(ctx, row.currentVersionId);
    if (!catalogueOpeners(version.terms, viewer)) continue;
    if (row.audienceVersionId) {
      const matches = viewer.asked !== null
        ? await audienceMatches(ctx, { version: row.audienceVersionId, on: viewer.on, relationshipId: viewer.asked })
        : await audienceMatches(ctx, { version: row.audienceVersionId, on: viewer.on, personId: viewer.personId });
      if (!matches) continue;
    }
    entries.push({ row, version });
  }
  return entries;
}
