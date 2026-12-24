/**
 * The requester panel: what a Desk Agent may know about the person who asked, beside the request
 * they are answering. `requesterPanel(ctx, { requestId })`, for an agent who reads the request
 * (both keys, no conflict; anyone else gets `not_found`):
 *
 * - The person: their everyday name and, only when the agent's Grant under
 *   `huvela.services.handle` covers them for `employment` (the read is access-logged), the
 *   relationship the request was made under: its kind, Registration Number, Legal Entity,
 *   Establishment, Job, manager, and whether they are away today. Otherwise `employment` is `null`: the request itself is all the
 *   agent knows.
 * - The person's other Service Requests the agent could open as an agent, newest first; a
 *   restricted one only when it is on this request's Desk.
 * - The rows of the registered request sources (`registerRequestSource`) that answer for an agent
 *   (`listForAgent`), each under its owner's own rule. A source that fails is left out.
 *
 * - Contact Preference is shown only with employment cover.
 */
import { and, desc, eq, ne, or } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { UNKNOWN, people } from '../../../kernel/people-port';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { getJob } from '../../org';
import { factsMany } from '../../people';
import { type BulletinView, addressedBulletins } from '../offer/bulletins';
import type { ServiceLabels } from '../offer/domain/catalog';
import { servicesToday } from '../offer/kinds';
import { type RequestSourceRow, requestSources } from '../offer/registry';
import type { RequestState } from '../requests/domain/lifecycle';
import { notFound } from '../requests/errors';
import { agentCovers, agentReach } from '../requests/keys';
import { labelsOf, namesOf } from '../requests/lenses';
import { type RequestRow, servicesRequest } from '../requests/schema';
import { awayToday } from './away';
import { type ContactPreference, readPreference } from './contact';
import { desksByIds } from './desks';
import { noPermission } from './errors';
import { SERVICES_HANDLE } from './kinds';

/** The most other requests the panel lists. */
export const PANEL_REQUESTS = 20;

export interface RequesterEmployment {
  readonly kind: string;
  readonly registrationNumber: string | null;
  readonly legalEntityName: string;
  /** `null` when not known on the day. */
  readonly establishmentName: string | null;
  readonly jobTitle: string | null;
  readonly managerName: string | null;
  /** Away for the whole day today, as the absence overlay tells (no type, no reason). */
  readonly away: boolean;
}

export interface RequesterPanel {
  readonly bulletins: readonly BulletinView[];
  readonly contactPreference: ContactPreference | null;
  readonly personId: Id;
  readonly name: string;
  /** `null` when the agent's Grant does not cover the person for `employment`, or the request names no relationship. */
  readonly employment: RequesterEmployment | null;
  readonly requests: readonly {
    readonly id: Id;
    readonly protocol: string;
    readonly labels: ServiceLabels;
    readonly restricted: boolean;
    readonly state: RequestState;
    readonly deskName: string;
    readonly submittedAt: RequestRow['submittedAt'];
  }[];
  readonly sources: readonly { readonly sourceId: string; readonly labelKey: string; readonly rows: readonly RequestSourceRow[] }[];
}

/** Each read is its owner's; one that is not known yields `null` rather than failing the panel. */
async function known<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  }
  catch {
    return null;
  }
}

async function employmentOf(ctx: OperationContext, relationshipId: Id): Promise<RequesterEmployment | null> {
  const on = servicesToday(ctx);
  const port = people(ctx);
  const [facts] = await port.relationshipFacts(ctx, { on, relationshipIds: [relationshipId] });
  const base = facts ?? await port.employment(ctx, { relationshipId });
  if (!base) return null;
  const entity = await known(() => getLegalEntity(ctx, { id: base.legalEntityId }));
  const establishmentId = facts && facts.establishmentId !== UNKNOWN ? facts.establishmentId : null;
  const establishment = establishmentId ? await known(() => getEstablishment(ctx, { id: establishmentId, on })) : null;
  const jobId = facts && facts.jobId !== UNKNOWN ? facts.jobId : null;
  const job = jobId ? await known(() => getJob(ctx, { id: jobId, on })) : null;
  const manager = await port.managerOf(ctx, { relationshipId, on });
  const managerFacts = manager.relationshipId ? await port.employment(ctx, { relationshipId: manager.relationshipId }) : null;
  const managerName = managerFacts ? (await port.displayNames(ctx, { personIds: [managerFacts.personId], purpose: 'everyday' })).get(managerFacts.personId) ?? null : null;
  const recorded = await known(() => factsMany(ctx, { relationshipIds: [relationshipId], date: on, groups: [] }));
  return {
    kind: facts?.kind ?? recorded?.get(relationshipId)?.kind ?? '',
    registrationNumber: recorded?.get(relationshipId)?.registrationNumber ?? null,
    legalEntityName: entity?.displayName ?? '',
    establishmentName: establishment ? establishment.attributes?.name ?? establishment.registrationFormatted : null,
    jobTitle: job?.current?.title ?? null,
    managerName,
    away: (await awayToday(ctx, [base.personId])).has(base.personId),
  };
}

/** The requester panel of a request the viewer reads as a Desk Agent. */
export const requesterPanel = defineQuery('services.requesterPanel', async (ctx, input: { requestId: Id }): Promise<RequesterPanel> => {
  if (!ctx.can(SERVICES_HANDLE)) throw noPermission(SERVICES_HANDLE);
  const [row] = await ctx.tx.select().from(servicesRequest).where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, input.requestId)));
  if (!row || !(await agentReach(ctx, [row])).has(row.id)) throw notFound();
  const personId = row.requesterPersonId;
  const relationshipId = row.requesterRelationshipId;
  const name = (await namesOf(ctx, [personId])).get(personId) ?? '';
  const legalEntityId = relationshipId ? (await people(ctx).employment(ctx, { relationshipId }))?.legalEntityId ?? row.legalEntityId : row.legalEntityId;
  const covered = relationshipId !== null && await agentCovers(ctx, { personId, relationshipId, legalEntityId }, 'employment');
  const employment = covered && relationshipId ? await employmentOf(ctx, relationshipId) : null;

  const others = await ctx.tx.select().from(servicesRequest)
    .where(and(
      eq(servicesRequest.organizationId, ctx.organization.id),
      ne(servicesRequest.id, row.id),
      or(eq(servicesRequest.requesterPersonId, personId), eq(servicesRequest.dataSubjectPersonId, personId)),
    ))
    .orderBy(desc(servicesRequest.submittedAt), desc(servicesRequest.id))
    .limit(200);
  const reach = await agentReach(ctx, others);
  const listed = others.filter(other => reach.has(other.id) && (!other.restricted || other.deskId === row.deskId)).slice(0, PANEL_REQUESTS);
  const labels = await labelsOf(ctx, listed.map(other => other.serviceId));
  const desks = await desksByIds(ctx, [row.deskId, ...listed.map(other => other.deskId)]);
  const deskKey = desks.get(row.deskId)?.key;
  const viewer = await accessContext(ctx);

  const sources: { sourceId: string; labelKey: string; rows: readonly RequestSourceRow[] }[] = [];
  for (const source of requestSources()) {
    if (!source.listForAgent) continue;
    const rows = await known(async () => source.listForAgent!(ctx, { personId }));
    if (rows && rows.length > 0) sources.push({ sourceId: source.id, labelKey: source.labelKey, rows });
  }
  return {
    personId,
    name,
    employment,
    bulletins: await addressedBulletins(ctx, { personId: viewer.personId, stage: viewer.stage, on: servicesToday(ctx), asked: null }, bulletin => bulletin.surface === 'desk' && bulletin.key === deskKey),
    contactPreference: covered ? await readPreference(ctx, personId) : null,
    requests: listed.map(other => ({
      id: other.id,
      protocol: other.protocol,
      labels: labels.get(other.serviceId) ?? {},
      restricted: other.restricted,
      state: other.state,
      deskName: desks.get(other.deskId)?.name ?? '',
      submittedAt: other.submittedAt,
    })),
    sources,
  };
});
