/**
 * Routing gaps at configuration time, under `huvela.services.configure`.
 *
 * `routingGaps(ctx, {})` lists, for every published Desk Service, each routing rule (or its default
 * Desk) that receives the requests of some Legal Entity's people while that Desk has no agent
 * covering them for the Service's Data Class: nobody there holds now one Grant of one of its Access
 * Profiles over the whole Legal Entity carrying the class, on its member list when it has one. A
 * request routed there would arrive as a routing gap. Nothing widens the route to cover it: the
 * remedy is a Grant, a member, or another rule.
 *
 * Which Legal Entities a rule receives comes from routing every Establishment of the Organization
 * (and each Legal Entity with its Establishment unknown) through the rules, so a rule an earlier
 * one shadows lists nothing. A Grant limited to units does not count here, since nothing tells
 * which people it leaves out; a request it does cover is not flagged at submission.
 */
import { eq } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { listEstablishments, listLegalEntities } from '../../../kernel/structure';
import { type DeskRow, desksByIds } from '../desk/desks';
import { noPermission } from '../desk/errors';
import { routingTargets } from '../requests/domain/routing';
import { deskCovers } from '../requests/keys';
import { routingOf } from '../requests/routing';
import type { ServiceLabels } from './domain/catalog';
import type { ServiceDataClass } from './domain/desk-service';
import { findVersion } from './desk-services';
import { SERVICES_CONFIGURE } from './kinds';
import { servicesDeskService } from './schema';

export interface RoutingGap {
  readonly serviceKey: string;
  readonly labels: ServiceLabels;
  readonly dataClass: ServiceDataClass;
  readonly restricted: boolean;
  /** The rule's position, from 1; `null` for the Service's default Desk. */
  readonly rule: number | null;
  readonly desk: { readonly key: string; readonly name: string };
  readonly legalEntity: { readonly id: Id; readonly name: string };
}

/** Every rule or default Desk of a published Desk Service that nobody there covers for some Legal Entity. */
export const routingGaps = defineQuery('services.routingGaps', async (ctx: OperationContext, _input: Record<string, never>): Promise<{ readonly items: readonly RoutingGap[] }> => {
  if (!ctx.can(SERVICES_CONFIGURE)) throw noPermission(SERVICES_CONFIGURE);
  const services = await ctx.tx.select().from(servicesDeskService)
    .where(eq(servicesDeskService.organizationId, ctx.organization.id))
    .orderBy(servicesDeskService.last, servicesDeskService.key);
  const entities = await listLegalEntities(ctx, {});
  const establishments = await listEstablishments(ctx, {});
  const places = entities.map(entity => ({
    legalEntityId: entity.id as string,
    country: entity.country,
    establishmentIds: establishments.filter(item => item.legalEntityId === entity.id && item.active).map(item => item.id as string),
  }));
  const names = new Map<string, string>(entities.map(entity => [entity.id, entity.displayName]));
  const desks = new Map<Id, DeskRow>();
  const covered = new Map<string, boolean>();
  const items: RoutingGap[] = [];
  for (const service of services) {
    if (service.state !== 'published' || !service.currentVersionId || !service.deskId) continue;
    const version = await findVersion(ctx, service.currentVersionId);
    const rules = (await routingOf(ctx, service.id))?.rules ?? [];
    const missing = [service.deskId, ...rules.map(rule => rule.deskId)].filter(id => !desks.has(id));
    for (const [id, desk] of await desksByIds(ctx, missing)) desks.set(id, desk);
    const targets = routingTargets(rules.map(rule => ({ when: rule.when, desk: rule.deskId as string })), service.deskId as string, places);
    for (const target of targets) {
      const desk = desks.get(target.desk as Id);
      if (!desk) continue;
      const key = `${desk.id}|${target.legalEntityId}|${version.dataClass}|${version.restricted}`;
      let ok = covered.get(key);
      if (ok === undefined) {
        ok = await deskCovers(ctx, desk, { legalEntityId: target.legalEntityId as Id, dataClass: version.dataClass, restricted: version.restricted });
        covered.set(key, ok);
      }
      if (ok) continue;
      items.push({
        serviceKey: service.key,
        labels: service.labels,
        dataClass: version.dataClass,
        restricted: version.restricted,
        rule: target.rule === null ? null : target.rule + 1,
        desk: { key: desk.key, name: desk.name },
        legalEntity: { id: target.legalEntityId as Id, name: names.get(target.legalEntityId) ?? '' },
      });
    }
  }
  return { items };
});
