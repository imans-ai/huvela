/**
 * Routing a Service Request to a Desk.
 *
 * - `setRouting(ctx, { serviceKey, rules })`, under `huvela.services.configure`: a Desk Service's
 *   ordered rules `{ when: { legalEntityId?, establishmentId?, country? }, desk }` (send the
 *   version you read). Each Desk is named by its key; a Legal Entity or Establishment it names must
 *   exist; a restricted Service routes only to Desks with a member list.
 * - `serviceRouting(ctx, {})`, under the same Permission: every Desk Service that is not retired
 *   with its default Desk and its rules, and the Desks, Legal Entities and Establishments a rule may
 *   name, for the settings page.
 *
 * For the other groups: `routeRequest` gives the Desk a new request goes to, over the Employment
 * Relationship the requester chose (its Legal Entity and that entity's country, and its
 * Establishment today when it is known), the first rule that holds or the Service's default Desk;
 * `routingOf` reads the rules as stored.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, UNKNOWN, people } from '../../../kernel/people-port';
import { getLegalEntity, listEstablishments, listLegalEntities } from '../../../kernel/structure';
import { type DeskRow, deskByKey, desksByIds, findDesk } from '../desk/desks';
import { servicesDesk } from '../desk/schema';
import { refuseWork as refuse } from '../desk/worklist-errors';
import { type DeskServiceRow, findDeskService, findVersion } from '../offer/desk-services';
import type { ServiceLabels } from '../offer/domain/catalog';
import { SERVICES_CONFIGURE, deskServiceKind, servicesToday } from '../offer/kinds';
import { servicesDeskService } from '../offer/schema';
import { type RoutingCondition, type RoutingFacts, checkRoutingRules, isRoutingProblem, routeOf } from './domain/routing';
import { noPermission, notFound, refuse as refuseRequest } from './errors';
import { type RoutingRow, type StoredRoutingRule, servicesServiceRouting } from './schema';

export interface RoutingRuleView {
  readonly when: RoutingCondition;
  readonly desk: string;
}

export interface ServiceRoutingView {
  readonly serviceKey: string;
  readonly labels: ServiceLabels;
  readonly restricted: boolean;
  /** The Service's default Desk (its settings), where a request goes when no rule holds. */
  readonly defaultDesk: string | null;
  readonly rules: readonly RoutingRuleView[];
  /** The version of the rules to send back; 0 while the Service has none. */
  readonly version: number;
}

export interface RoutingPlaces {
  readonly desks: readonly { readonly key: string; readonly name: string; readonly memberList: boolean }[];
  readonly legalEntities: readonly { readonly id: Id; readonly name: string; readonly country: string }[];
  readonly establishments: readonly { readonly id: Id; readonly legalEntityId: Id; readonly name: string }[];
}

export interface SetRoutingInput {
  readonly serviceKey: string;
  readonly rules: unknown;
}

export async function routingOf(ctx: OperationContext, serviceId: Id, options: { lock?: boolean } = {}): Promise<RoutingRow | null> {
  const query = ctx.tx.select().from(servicesServiceRouting)
    .where(and(eq(servicesServiceRouting.organizationId, ctx.organization.id), eq(servicesServiceRouting.serviceId, serviceId)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** The facts a request is routed over: the relationship's Legal Entity, its country, and its Establishment today when known. */
async function routingFacts(ctx: OperationContext, relationship: EmploymentFacts): Promise<RoutingFacts> {
  const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
  const setting = await people(ctx).workSetting(ctx, { relationshipId: relationship.relationshipId, on: servicesToday(ctx) });
  return {
    legalEntityId: relationship.legalEntityId,
    country: entity.country,
    establishmentId: setting === null || setting === UNKNOWN ? null : setting.establishmentId,
  };
}

/** The Desk a new request for the Service goes to, and the rule that chose it (`null`: the default Desk). */
export async function routeRequest(ctx: OperationContext, input: { service: DeskServiceRow; relationship: EmploymentFacts }): Promise<{ desk: DeskRow; rule: number | null }> {
  if (!input.service.deskId) throw refuseRequest('domain_rule_violated', 'no_desk');
  const stored = (await routingOf(ctx, input.service.id))?.rules ?? [];
  const facts = stored.length === 0 ? null : await routingFacts(ctx, input.relationship);
  const route = facts
    ? routeOf(stored.map(rule => ({ when: rule.when, desk: rule.deskId })), input.service.deskId, facts)
    : { desk: input.service.deskId, rule: null };
  return { desk: await findDesk(ctx, route.desk), rule: route.rule };
}

/** Whether the Service's current version or its draft is restricted. */
async function restrictedService(ctx: OperationContext, service: DeskServiceRow): Promise<boolean> {
  const current = service.currentVersionId ? (await findVersion(ctx, service.currentVersionId)).restricted : false;
  return current || service.draftTerms?.restricted === true;
}

async function viewOf(ctx: OperationContext, service: DeskServiceRow, routing: RoutingRow | null, desks: ReadonlyMap<Id, DeskRow>): Promise<ServiceRoutingView> {
  return {
    serviceKey: service.key,
    labels: service.labels,
    restricted: await restrictedService(ctx, service),
    defaultDesk: service.deskId ? desks.get(service.deskId)?.key ?? null : null,
    rules: (routing?.rules ?? []).map(rule => ({ when: rule.when, desk: desks.get(rule.deskId)?.key ?? '' })),
    version: routing?.version ?? 0,
  };
}

/** Writes a Desk Service's routing rules without the Permission check; the command and the demo come here. */
export async function writeRouting(ctx: CommandContext, input: SetRoutingInput): Promise<ServiceRoutingView> {
  const service = await findDeskService(ctx, input.serviceKey, { lock: true });
  if (!service) throw notFound('service');
  if (service.state === 'retired') throw refuse('domain_rule_violated', 'service_retired');
  const checked = checkRoutingRules(input.rules);
  if (isRoutingProblem(checked)) throw refuse('invalid_input', checked.rule, checked.field, checked.params ?? {});
  const restricted = await restrictedService(ctx, service);
  const entities = new Set(checked.some(rule => rule.when.legalEntityId) ? (await listLegalEntities(ctx, { includeInactive: true })).map(item => item.id as string) : []);
  const establishments = new Set(checked.some(rule => rule.when.establishmentId) ? (await listEstablishments(ctx, { includeInactive: true })).map(item => item.id as string) : []);
  const rules: StoredRoutingRule[] = [];
  for (const [index, rule] of checked.entries()) {
    const desk = await deskByKey(ctx, rule.desk);
    if (!desk) throw refuse('invalid_input', 'unknown_desk', ['rules', index, 'desk']);
    if (restricted && desk.memberPersonIds === null) throw refuse('domain_rule_violated', 'restricted_needs_member_list', ['rules', index, 'desk']);
    if (rule.when.legalEntityId && !entities.has(rule.when.legalEntityId)) throw refuse('invalid_input', 'unknown_legal_entity', ['rules', index, 'when', 'legalEntityId']);
    if (rule.when.establishmentId && !establishments.has(rule.when.establishmentId)) throw refuse('invalid_input', 'unknown_establishment', ['rules', index, 'when', 'establishmentId']);
    rules.push({ when: rule.when, deskId: desk.id });
  }
  const existing = await routingOf(ctx, service.id, { lock: true });
  const table = servicesServiceRouting;
  // A Service without rules is at version 0, as `serviceRouting` reads it.
  ctx.expectVersion(existing?.version ?? 0);
  let row: RoutingRow | undefined;
  if (existing) {
    [row] = await ctx.tx.update(table).set({ rules, version: existing.version + 1 })
      .where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, existing.id)))
      .returning();
  }
  else {
    [row] = await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, serviceId: service.id, rules }).returning();
  }
  await recordAuditEvent(ctx, {
    action: 'services.routing.saved',
    subject: { kind: deskServiceKind, id: service.id },
    changes: [{ table, id: row!.id, fields: [{ column: table.rules, ...(existing ? { from: JSON.stringify(existing.rules) } : {}), to: JSON.stringify(rules) }] }],
  });
  const desks = await desksByIds(ctx, [...rules.map(rule => rule.deskId), ...(service.deskId ? [service.deskId] : [])]);
  return viewOf(ctx, service, row!, desks);
}

/** Writes a Desk Service's ordered routing rules. */
export const setRouting = defineCommand('services.setRouting', async (ctx, input: SetRoutingInput): Promise<ServiceRoutingView> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  return writeRouting(ctx, input);
});

/** Every Desk Service that is not retired with its routing, and what a rule may name. */
export const serviceRouting = defineQuery('services.serviceRouting', async (ctx, _input: Record<string, never>): Promise<{ readonly items: readonly ServiceRoutingView[]; readonly places: RoutingPlaces }> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  const services = (await ctx.tx.select().from(servicesDeskService)
    .where(eq(servicesDeskService.organizationId, ctx.organization.id))
    .orderBy(servicesDeskService.last, servicesDeskService.key))
    .filter(row => row.state !== 'retired');
  const routings = await ctx.tx.select().from(servicesServiceRouting).where(eq(servicesServiceRouting.organizationId, ctx.organization.id));
  const byService = new Map(routings.map(row => [row.serviceId, row]));
  const allDesks = await ctx.tx.select().from(servicesDesk).where(eq(servicesDesk.organizationId, ctx.organization.id));
  const desks = new Map(allDesks.map(row => [row.id, row]));
  const items: ServiceRoutingView[] = [];
  for (const service of services) items.push(await viewOf(ctx, service, byService.get(service.id) ?? null, desks));
  const entities = await listLegalEntities(ctx, {});
  const establishments = await listEstablishments(ctx, {});
  return {
    items,
    places: {
      desks: [...desks.values()].sort((a, b) => a.key.localeCompare(b.key)).map(row => ({ key: row.key, name: row.name, memberList: row.memberPersonIds !== null })),
      legalEntities: entities.map(item => ({ id: item.id, name: item.displayName, country: item.country })),
      establishments: establishments.map(item => ({ id: item.id, legalEntityId: item.legalEntityId, name: item.attributes?.name ?? item.registrationFormatted })),
    },
  };
});
