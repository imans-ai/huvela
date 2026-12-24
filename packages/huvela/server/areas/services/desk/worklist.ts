/**
 * The Desk Agent's worklist, under `huvela.services.handle`.
 *
 * `worklist(ctx, { view, q?, service?, category?, desk?, state?, legalEntity?, origin?, assignee?,
 * page?, pageSize? })` answers one page of the list grammar and the options of its filters.
 *
 * - Views: `mine` (assigned to the viewer), `unassigned`, `waiting` (on the requester), `on_hold`,
 *   `to_tell` (Desk Replies not yet given to a person who cannot sign in), `routing_gaps` (Desk
 *   Leads) and `all` (every active request of every Desk the viewer answers). "Due today" and
 *   "Overdue" join with the service levels.
 * - Every view but `routing_gaps` lists only what the viewer reads as a Desk Agent: both keys and
 *   no conflict, the same rule as the detail. A request they cannot open is absent, never redacted.
 * - `routing_gaps`: the active, unassigned requests nobody on their Desk could read when they
 *   arrived, for a Desk Lead of that Desk, and every one of them for a lead of the Organization's
 *   fallback Desk. Metadata only: the Protocol Number, the Legal Entity, the Desk and, unless the
 *   request is restricted, the Service. Never the requester or the content.
 * - The search matches the Protocol Number, the requester's name and the Service; the filters are
 *   the Service, its category, the Desk, the state, the Legal Entity, the Request Origin and the
 *   assignee (`none`, or a Person). Newest activity first; at most the latest
 *   `WORKLIST_SCAN` requests of a view are considered.
 */
import { and, desc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type ListPage, type OperationContext, defineQuery, matchesWords, pageOf, searchWords } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { listLegalEntities } from '../../../kernel/structure';
import { dataLocale } from '../offer/catalog';
import type { ServiceCategory, ServiceLabels } from '../offer/domain/catalog';
import { servicesDeskService } from '../offer/schema';
import { requestClocks, targetStatus, type TargetStatus } from '../requests/clocks';
import type { HoldReason, RequestOrigin, RequestState } from '../requests/domain/lifecycle';
import { agentReach } from '../requests/keys';
import { isToTell, namesOf } from '../requests/lenses';
import type { RequestPriority } from '../requests/resolution';
import { type RequestRow, servicesMessage, servicesMessageDelivery, servicesRequest } from '../requests/schema';
import { awayToday } from './away';
import { onMemberList } from './domain/desk';
import { noPermission } from './errors';
import { SERVICES_HANDLE } from './kinds';
import { servicesDesk } from './schema';

export const WORKLIST_VIEWS = ['mine', 'unassigned', 'waiting', 'on_hold', 'due_today', 'overdue', 'to_tell', 'routing_gaps', 'all'] as const;
export type WorklistView = (typeof WORKLIST_VIEWS)[number];

/** The most requests one view considers, newest activity first. */
export const WORKLIST_SCAN = 500;

const ACTIVE: readonly RequestState[] = ['open', 'waiting_requester', 'on_hold'];

export interface WorklistInput {
  readonly view?: WorklistView;
  readonly q?: string;
  readonly service?: readonly string[];
  readonly category?: readonly ServiceCategory[];
  readonly desk?: readonly string[];
  readonly state?: readonly RequestState[];
  readonly legalEntity?: readonly Id[];
  readonly origin?: readonly RequestOrigin[];
  readonly priority?: readonly RequestPriority[];
  /** `none` for unassigned requests, or a Person's id. */
  readonly assignee?: string | null;
  readonly page?: number;
  readonly pageSize?: number;
}

export interface WorklistRow {
  readonly id: Id;
  readonly protocol: string;
  /** `null` on a routing gap of a restricted request: its Service is not shown outside its Desk. */
  readonly labels: ServiceLabels | null;
  readonly category: ServiceCategory | null;
  readonly restricted: boolean;
  readonly state: RequestState;
  readonly holdReason: HoldReason | null;
  readonly newMessage: boolean;
  readonly priority: RequestPriority | null;
  readonly targetStatus: TargetStatus;
  /** `null` on a routing gap the viewer cannot read. */
  readonly requesterName: string | null;
  readonly desk: { readonly key: string; readonly name: string };
  readonly legalEntityName: string;
  readonly origin: RequestOrigin;
  /** Who holds it, and whether they are away today (nothing moves because of it). */
  readonly assignee: { readonly personId: Id; readonly name: string; readonly away: boolean } | null;
  readonly toTell: number;
  readonly uncovered: boolean;
  /** The viewer reads it as an agent and may open it. */
  readonly readable: boolean;
  readonly submittedAt: RequestRow['submittedAt'];
  readonly updatedAt: RequestRow['updatedAt'];
}

export interface WorklistOptions {
  readonly services: readonly { readonly key: string; readonly labels: ServiceLabels; readonly category: ServiceCategory }[];
  readonly desks: readonly { readonly key: string; readonly name: string }[];
  readonly legalEntities: readonly { readonly id: Id; readonly name: string }[];
  readonly assignees: readonly { readonly personId: Id; readonly name: string }[];
}

export interface WorklistPage extends ListPage<WorklistRow> {
  readonly view: WorklistView;
  /** The viewer leads a Desk: the `routing_gaps` view is theirs. */
  readonly lead: boolean;
  readonly options: WorklistOptions;
}

function statesOf(view: WorklistView, asked: readonly RequestState[] | undefined): RequestState[] {
  const base: readonly RequestState[] = view === 'waiting'
    ? ['waiting_requester']
    : view === 'on_hold'
      ? ['on_hold']
      : view === 'to_tell'
        ? [...ACTIVE, 'resolved']
        : ACTIVE;
  return asked && asked.length > 0 ? base.filter(state => asked.includes(state)) : [...base];
}

/** The Replies to tell per request, among `ids`. */
export async function toTellOf(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, number>> {
  const out = new Map<Id, number>();
  if (ids.length === 0) return out;
  const replies = await ctx.tx.select().from(servicesMessage)
    .where(and(eq(servicesMessage.organizationId, ctx.organization.id), inArray(servicesMessage.requestId, [...ids]), eq(servicesMessage.kind, 'reply')));
  if (replies.length === 0) return out;
  const deliveries = await ctx.tx.select().from(servicesMessageDelivery)
    .where(and(eq(servicesMessageDelivery.organizationId, ctx.organization.id), inArray(servicesMessageDelivery.requestId, [...ids])));
  for (const message of replies) {
    if (isToTell(message, deliveries.filter(item => item.messageId === message.id))) out.set(message.requestId, (out.get(message.requestId) ?? 0) + 1);
  }
  return out;
}

/** The requests of a view and its filters, as the viewer may list them. */
export const worklist = defineQuery('services.worklist', async (ctx, input: WorklistInput): Promise<WorklistPage> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const view: WorklistView = input.view && (WORKLIST_VIEWS as readonly string[]).includes(input.view) ? input.view : 'all';
  const org = ctx.organization.id;
  const me = await linkedPersonOf(ctx);
  const desks = await ctx.tx.select().from(servicesDesk).where(eq(servicesDesk.organizationId, org)).orderBy(servicesDesk.key);
  const deskById = new Map(desks.map(desk => [desk.id, desk]));
  const led = me === null ? [] : desks.filter(desk => desk.leadPersonIds.includes(me));
  const services = await ctx.tx.select({ id: servicesDeskService.id, key: servicesDeskService.key, labels: servicesDeskService.labels, category: servicesDeskService.category })
    .from(servicesDeskService)
    .where(eq(servicesDeskService.organizationId, org))
    .orderBy(servicesDeskService.last, servicesDeskService.key);
  const serviceById = new Map(services.map(service => [service.id, service]));
  const entities = new Map<Id, string>((await listLegalEntities(ctx, { includeInactive: true })).map(entity => [entity.id, entity.displayName]));

  // Nothing to read: "mine" for someone linked to no Person, the gaps for someone who leads no Desk.
  const nothing = (view === 'mine' && me === null) || (view === 'routing_gaps' && led.length === 0);
  const conditions: SQL[] = [eq(servicesRequest.organizationId, org), inArray(servicesRequest.state, statesOf(view, input.state))];
  if (view === 'mine' && me !== null) conditions.push(eq(servicesRequest.assigneePersonId, me));
  if (view === 'unassigned' || view === 'routing_gaps') conditions.push(isNull(servicesRequest.assigneePersonId));
  if (view === 'routing_gaps') {
    conditions.push(eq(servicesRequest.uncovered, true));
    // A lead of the fallback Desk sees every gap; any other lead, those of the Desks they lead.
    if (!led.some(desk => desk.fallback)) conditions.push(inArray(servicesRequest.deskId, led.map(desk => desk.id)));
  }
  if (input.desk && input.desk.length > 0) conditions.push(inArray(servicesRequest.deskId, desks.filter(desk => input.desk!.includes(desk.key)).map(desk => desk.id)));
  if (input.service && input.service.length > 0) conditions.push(inArray(servicesRequest.serviceId, services.filter(service => input.service!.includes(service.key)).map(service => service.id)));
  if (input.legalEntity && input.legalEntity.length > 0) conditions.push(inArray(servicesRequest.legalEntityId, [...input.legalEntity]));
  if (input.origin && input.origin.length > 0) conditions.push(inArray(servicesRequest.origin, [...input.origin]));
  if (input.assignee === 'none') conditions.push(isNull(servicesRequest.assigneePersonId));
  else if (input.assignee) conditions.push(eq(servicesRequest.assigneePersonId, input.assignee as Id));

  const scanned = nothing
    ? []
    : await ctx.tx.select().from(servicesRequest)
        .where(and(...conditions))
        .orderBy(desc(servicesRequest.updatedAt), desc(servicesRequest.id))
        .limit(WORKLIST_SCAN);
  const reach = await agentReach(ctx, scanned);
  const listed = view === 'routing_gaps' ? scanned : scanned.filter(row => reach.has(row.id));
  const toTell = await toTellOf(ctx, listed.filter(row => reach.has(row.id)).map(row => row.id));
  const visible = view === 'to_tell' ? listed.filter(row => (toTell.get(row.id) ?? 0) > 0) : listed;
  const names = await namesOf(ctx, visible.flatMap(row => [reach.has(row.id) ? row.requesterPersonId : null, row.assigneePersonId]));
  const away = await awayToday(ctx, visible.flatMap(row => (row.assigneePersonId ? [row.assigneePersonId] : [])));
  const locale = dataLocale(ctx);
  const words = searchWords(input.q);
  const rows: WorklistRow[] = [];
  for (const row of visible) {
    const service = serviceById.get(row.serviceId);
    const desk = deskById.get(row.deskId);
    const readable = reach.has(row.id);
    if (input.priority?.length && (!readable || !input.priority.includes(row.priority))) continue;
    const showService = readable || !row.restricted;
    const category = showService ? service?.category ?? null : null;
    if (input.category && input.category.length > 0 && (category === null || !input.category.includes(category))) continue;
    const labels = showService ? service?.labels ?? {} : null;
    const requesterName = readable ? names.get(row.requesterPersonId) ?? '' : null;
    if (!matchesWords(words, row.protocol, requesterName, labels?.[locale], labels?.['pt-br'], labels?.en, labels?.es)) continue;
    const status = readable ? targetStatus(await requestClocks(ctx, row), ctx.clock.now()) : null;
    if ((view === 'due_today' || view === 'overdue') && status !== view) continue;
    rows.push({
      id: row.id,
      protocol: row.protocol,
      labels,
      category,
      restricted: row.restricted,
      state: row.state,
      holdReason: readable ? row.holdReason : null,
      newMessage: readable && row.newMessage,
      priority: readable ? row.priority : null,
      targetStatus: status,
      requesterName,
      desk: { key: desk?.key ?? '', name: desk?.name ?? '' },
      legalEntityName: entities.get(row.legalEntityId) ?? '',
      origin: row.origin,
      assignee: row.assigneePersonId ? { personId: row.assigneePersonId, name: names.get(row.assigneePersonId) ?? '', away: away.has(row.assigneePersonId) } : null,
      toTell: toTell.get(row.id) ?? 0,
      uncovered: row.uncovered,
      readable,
      submittedAt: row.submittedAt,
      updatedAt: row.updatedAt,
    });
  }
  const assignees = new Map<Id, string>();
  for (const row of rows) {
    if (row.assignee) assignees.set(row.assignee.personId, row.assignee.name);
  }
  const page = pageOf(rows.sort((a, b) => Number(b.priority === 'urgent') - Number(a.priority === 'urgent')), input);
  return {
    ...page,
    view,
    lead: led.length > 0,
    options: {
      services: services.map(service => ({ key: service.key, labels: service.labels, category: service.category })),
      desks: desks.filter(desk => onMemberList({ members: desk.memberPersonIds }, me) || (me !== null && desk.leadPersonIds.includes(me))).map(desk => ({ key: desk.key, name: desk.name })),
      legalEntities: [...entities].map(([id, name]) => ({ id, name })),
      assignees: [...assignees].map(([personId, name]) => ({ personId, name })).sort((a, b) => a.name.localeCompare(b.name)),
    },
  };
});
