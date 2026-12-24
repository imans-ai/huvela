/**
 * The Custodian queue ("Pages and navigation" `/huvela/assets`): what to provide, returns due and
 * overdue Custodies, terms still waiting, requests, and open occurrences, each line with the
 * holder's journey card and nothing else (no documents, pay or health). Every line is read through
 * the access module with `huvela.assets.view`, so a Custodian scoped to an Establishment or a Legal
 * Entity sees only theirs; a line can be claimed and keeps who acted.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { acceptanceStatus } from '../../../kernel/documents';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { field, holderPopulation, readAboutHolders } from './access';
import { type OccurrenceKind, type ProvisionOrigin, type ProvisionState, type ReturnDueState, overdueDays } from './domain/model';
import { noPermission } from './errors';
import { type HolderCard, holderCards } from './holders';
import { ASSETS_VIEW, assetsToday, deliveryKind, occurrenceKind, provisionKind, requestKind, returnDueKind } from './kinds';
import { readCustodies } from './custodies';
import { assetsCustody, assetsDelivery, assetsOccurrence, assetsProvision, assetsRequest, assetsReturnDue } from './schema';
import { type CustodyView, custodyViews, itemLabels } from './views';

export interface ProvisionLine {
  readonly id: Id;
  readonly holder: HolderCard | null;
  readonly relationshipId: Id;
  readonly assetTypeId: Id;
  readonly assetTypeName: string;
  readonly quantity: number;
  readonly origin: ProvisionOrigin;
  readonly state: ProvisionState;
  readonly assetId: Id | null;
  readonly assetTag: string | null;
  readonly reservedUntil: LocalDate | null;
  readonly claimedBy: string | null;
  readonly version: number;
}

export interface ReturnLine {
  readonly id: Id;
  readonly holder: HolderCard | null;
  readonly custodyId: Id;
  readonly assetTypeName: string;
  readonly tag: string | null;
  readonly dueOn: LocalDate;
  readonly overdueDays: number | null;
  readonly state: ReturnDueState;
  readonly trackingReference: string | null;
  readonly claimedBy: string | null;
  readonly version: number;
}

export interface TermLine {
  readonly termVersionId: Id;
  readonly deliveryId: Id;
  readonly holder: HolderCard | null;
  readonly deliveredAt: string;
  readonly termDocumentId: Id | null;
  readonly version: number;
}

export interface RequestLine {
  readonly id: Id;
  readonly holder: HolderCard | null;
  readonly assetTypeName: string;
  readonly quantity: number;
  readonly justification: string | null;
  readonly awaitingApproval: boolean;
  readonly requestedAt: string;
}

export interface OccurrenceLine {
  readonly id: Id;
  readonly holder: HolderCard | null;
  readonly custodyId: Id;
  readonly kind: OccurrenceKind;
  readonly assetTypeName: string;
  readonly tag: string | null;
  readonly occurredOn: LocalDate;
  readonly description: string | null;
  readonly version: number;
}

export interface CustodianQueue {
  readonly provide: readonly ProvisionLine[];
  readonly returns: readonly ReturnLine[];
  /** Open Custodies past their expected return with no return line (a forgotten loan). */
  readonly overdue: readonly CustodyView[];
  readonly terms: readonly TermLine[];
  readonly requests: readonly RequestLine[];
  readonly occurrences: readonly OccurrenceLine[];
}

export interface QueueFilter {
  readonly legalEntityId?: Id | null;
  /** Only lines the viewer claimed. */
  readonly mine?: boolean;
}

function whose<T>(rows: readonly T[], get: (row: T) => Id | null): Id[] {
  return rows.flatMap((row) => {
    const id = get(row);
    return id ? [id] : [];
  });
}

async function provideLines(ctx: OperationContext, filter: QueueFilter): Promise<ProvisionLine[]> {
  type Row = { id: Id; relationshipId: Id; assetTypeId: Id; quantity: number; origin: ProvisionOrigin; state: ProvisionState; assetId: Id | null; reservedUntil: LocalDate | null; claimedBy: string | null; version: number };
  const rows = await readAboutHolders<Row>(ctx, {
    capability: ASSETS_VIEW,
    subjectKind: provisionKind,
    anchors: assetsProvision,
    tables: assetsProvision,
    query: ({ where, select }) => ctx.tx.select({
      id: assetsProvision.id,
      relationshipId: assetsProvision.relationshipId,
      assetTypeId: assetsProvision.assetTypeId,
      quantity: assetsProvision.quantity,
      origin: assetsProvision.origin,
      state: assetsProvision.state,
      assetId: assetsProvision.assetId,
      reservedUntil: assetsProvision.reservedUntil,
      claimedBy: assetsProvision.claimedBy,
      version: assetsProvision.version,
      ...select,
    }).from(assetsProvision).where(and(
      eq(assetsProvision.organizationId, ctx.organization.id),
      inArray(assetsProvision.state, ['planned', 'reserved']),
      ...(filter.legalEntityId ? [eq(assetsProvision.legalEntityId, filter.legalEntityId)] : []),
      where,
    )).orderBy(asc(assetsProvision.createdAt)).limit(500),
  });
  const whole = rows.filter(row => row.accessHidden.length === 0) as unknown as Row[];
  const labels = await itemLabels(ctx, { assetTypeIds: whole.map(row => row.assetTypeId), assetIds: whose(whole, row => row.assetId) });
  const cards = await holderCards(ctx, whole.map(row => row.relationshipId), assetsToday(ctx));
  return whole.map(row => ({
    ...row,
    holder: cards.get(row.relationshipId) ?? null,
    assetTypeName: labels.types.get(row.assetTypeId)?.name ?? '',
    assetTag: row.assetId ? labels.assets.get(row.assetId)?.tag ?? null : null,
  }));
}

async function returnLines(ctx: OperationContext, filter: QueueFilter): Promise<ReturnLine[]> {
  type Row = { id: Id; relationshipId: Id; custodyId: Id; dueOn: LocalDate; state: ReturnDueState; trackingReference: string | null; claimedBy: string | null; version: number };
  const rows = await readAboutHolders<Row>(ctx, {
    capability: ASSETS_VIEW,
    subjectKind: returnDueKind,
    anchors: assetsReturnDue,
    tables: assetsReturnDue,
    query: ({ where, select }) => ctx.tx.select({
      id: assetsReturnDue.id,
      relationshipId: assetsReturnDue.relationshipId,
      custodyId: assetsReturnDue.custodyId,
      dueOn: assetsReturnDue.dueOn,
      state: assetsReturnDue.state,
      trackingReference: assetsReturnDue.trackingReference,
      claimedBy: assetsReturnDue.claimedBy,
      version: assetsReturnDue.version,
      ...select,
    }).from(assetsReturnDue).where(and(
      eq(assetsReturnDue.organizationId, ctx.organization.id),
      inArray(assetsReturnDue.state, ['open', 'dispatched']),
      ...(filter.legalEntityId ? [eq(assetsReturnDue.legalEntityId, filter.legalEntityId)] : []),
      where,
    )).orderBy(asc(assetsReturnDue.dueOn)).limit(500),
  });
  const whole = rows.filter(row => row.accessHidden.length === 0) as unknown as Row[];
  const custodies = whole.length === 0
    ? []
    : await ctx.tx.select({ id: assetsCustody.id, assetId: assetsCustody.assetId, assetTypeId: assetsCustody.assetTypeId }).from(assetsCustody)
        .where(and(eq(assetsCustody.organizationId, ctx.organization.id), inArray(assetsCustody.id, whole.map(row => row.custodyId))));
  const labels = await itemLabels(ctx, { assetTypeIds: custodies.map(row => row.assetTypeId), assetIds: whose(custodies, row => row.assetId) });
  const cards = await holderCards(ctx, whole.map(row => row.relationshipId), assetsToday(ctx));
  const today = assetsToday(ctx);
  return whole.map((row) => {
    const custody = custodies.find(item => item.id === row.custodyId);
    return {
      id: row.id,
      holder: cards.get(row.relationshipId) ?? null,
      custodyId: row.custodyId,
      assetTypeName: custody ? labels.types.get(custody.assetTypeId)?.name ?? '' : '',
      tag: custody?.assetId ? labels.assets.get(custody.assetId)?.tag ?? null : null,
      dueOn: row.dueOn,
      overdueDays: row.state === 'open' ? overdueDays(row.dueOn, today) : null,
      state: row.state,
      trackingReference: row.trackingReference,
      claimedBy: row.claimedBy,
      version: row.version,
    };
  });
}

async function termLines(ctx: OperationContext, filter: QueueFilter): Promise<TermLine[]> {
  type Row = { id: Id; relationshipId: Id | null; deliveredAt: string; termDocumentId: Id | null; termRequestId: Id | null; version: number };
  const rows = await readAboutHolders<Row>(ctx, {
    capability: ASSETS_VIEW,
    subjectKind: deliveryKind,
    anchors: assetsDelivery,
    tables: assetsDelivery,
    query: ({ where, select }) => ctx.tx.select({
      id: assetsDelivery.id,
      relationshipId: assetsDelivery.relationshipId,
      deliveredAt: assetsDelivery.deliveredAt,
      termDocumentId: assetsDelivery.termDocumentId,
      termRequestId: assetsDelivery.termRequestId,
      version: assetsDelivery.version,
      ...select,
    }).from(assetsDelivery).where(and(
      eq(assetsDelivery.organizationId, ctx.organization.id),
      isNotNull(assetsDelivery.termRequestId),
      ...(filter.legalEntityId ? [eq(assetsDelivery.legalEntityId, filter.legalEntityId)] : []),
      where,
    )).orderBy(desc(assetsDelivery.deliveredAt)).limit(200),
  });
  const whole = rows.filter(row => row.accessHidden.length === 0) as unknown as Row[];
  const pending: (Row & { termVersionId: Id })[] = [];
  for (const row of whole) {
    if (!row.termRequestId) continue;
    const status = await acceptanceStatus(ctx, { requestId: row.termRequestId });
    if (status.state === 'pending') pending.push({ ...row, termVersionId: status.versionId });
  }
  const cards = await holderCards(ctx, whose(pending, row => row.relationshipId), assetsToday(ctx));
  return pending.map(row => ({
    deliveryId: row.id,
    holder: row.relationshipId ? cards.get(row.relationshipId) ?? null : null,
    deliveredAt: row.deliveredAt,
    termDocumentId: row.termDocumentId,
    termVersionId: row.termVersionId,
    version: row.version,
  }));
}

async function requestLines(ctx: OperationContext, filter: QueueFilter): Promise<RequestLine[]> {
  type Row = { id: Id; relationshipId: Id; assetTypeId: Id; quantity: number; justification: string; approvalCaseId: Id | null; createdAt: string };
  const rows = await readAboutHolders<Row>(ctx, {
    capability: ASSETS_VIEW,
    subjectKind: requestKind,
    anchors: assetsRequest,
    tables: assetsRequest,
    query: ({ where, select }) => ctx.tx.select({
      id: assetsRequest.id,
      relationshipId: assetsRequest.relationshipId,
      assetTypeId: assetsRequest.assetTypeId,
      quantity: assetsRequest.quantity,
      justification: assetsRequest.justification,
      approvalCaseId: assetsRequest.approvalCaseId,
      createdAt: assetsRequest.createdAt,
      ...select,
    }).from(assetsRequest).where(and(
      eq(assetsRequest.organizationId, ctx.organization.id),
      eq(assetsRequest.state, 'pending'),
      ...(filter.legalEntityId ? [eq(assetsRequest.legalEntityId, filter.legalEntityId)] : []),
      where,
    )).orderBy(asc(assetsRequest.createdAt)).limit(200),
  });
  const whole = rows.filter(row => row.accessHidden.length === 0) as unknown as Row[];
  const labels = await itemLabels(ctx, { assetTypeIds: whole.map(row => row.assetTypeId), assetIds: [] });
  const cards = await holderCards(ctx, whole.map(row => row.relationshipId), assetsToday(ctx));
  return whole.map(row => ({
    id: row.id,
    holder: cards.get(row.relationshipId) ?? null,
    assetTypeName: labels.types.get(row.assetTypeId)?.name ?? '',
    quantity: row.quantity,
    justification: row.justification,
    awaitingApproval: row.approvalCaseId !== null,
    requestedAt: row.createdAt,
  }));
}

async function occurrenceLines(ctx: OperationContext, filter: QueueFilter): Promise<OccurrenceLine[]> {
  type Row = { id: Id; relationshipId: Id | null; custodyId: Id; assetId: Id | null; kind: OccurrenceKind; occurredOn: LocalDate; description: string; version: number };
  const rows = await readAboutHolders<Row>(ctx, {
    capability: ASSETS_VIEW,
    subjectKind: occurrenceKind,
    anchors: assetsOccurrence,
    tables: assetsOccurrence,
    query: ({ where, select }) => ctx.tx.select({
      id: assetsOccurrence.id,
      relationshipId: assetsOccurrence.relationshipId,
      custodyId: assetsOccurrence.custodyId,
      assetId: assetsOccurrence.assetId,
      kind: assetsOccurrence.kind,
      occurredOn: assetsOccurrence.occurredOn,
      description: assetsOccurrence.description,
      version: assetsOccurrence.version,
      ...select,
    }).from(assetsOccurrence).where(and(
      eq(assetsOccurrence.organizationId, ctx.organization.id),
      isNull(assetsOccurrence.outcome),
      ...(filter.legalEntityId ? [eq(assetsOccurrence.legalEntityId, filter.legalEntityId)] : []),
      where,
    )).orderBy(asc(assetsOccurrence.occurredOn)).limit(200),
  });
  const visible = rows.filter(row => field(row, 'kind') !== null);
  const custodies = visible.length === 0
    ? []
    : await ctx.tx.select({ id: assetsCustody.id, assetTypeId: assetsCustody.assetTypeId }).from(assetsCustody)
        .where(and(eq(assetsCustody.organizationId, ctx.organization.id), inArray(assetsCustody.id, visible.map(row => field(row, 'custodyId')!))));
  const labels = await itemLabels(ctx, { assetTypeIds: custodies.map(row => row.assetTypeId), assetIds: whose(visible, row => field(row, 'assetId')) });
  const cards = await holderCards(ctx, whose(visible, row => field(row, 'relationshipId')), assetsToday(ctx));
  return visible.map((row) => {
    const custodyId = field(row, 'custodyId')!;
    const assetId = field(row, 'assetId');
    const relationshipId = field(row, 'relationshipId');
    const custody = custodies.find(item => item.id === custodyId);
    return {
      id: row.id,
      holder: relationshipId ? cards.get(relationshipId) ?? null : null,
      custodyId,
      kind: field(row, 'kind')!,
      assetTypeName: custody ? labels.types.get(custody.assetTypeId)?.name ?? '' : '',
      tag: assetId ? labels.assets.get(assetId)?.tag ?? null : null,
      occurredOn: field(row, 'occurredOn')!,
      description: field(row, 'description'),
      version: field(row, 'version') ?? 1,
    };
  });
}

/** Everything waiting on the viewer as a Custodian, by section. */
export const queue = defineQuery('assets.queue', async (ctx, input: QueueFilter): Promise<CustodianQueue> => {
  if (!ctx.can(ASSETS_VIEW)) throw noPermission(ASSETS_VIEW);
  const today = assetsToday(ctx);
  const [provide, returns, terms, requests, occurrences] = [
    await provideLines(ctx, input),
    await returnLines(ctx, input),
    await termLines(ctx, input),
    await requestLines(ctx, input),
    await occurrenceLines(ctx, input),
  ];
  const lined = new Set(returns.map(line => line.custodyId));
  const overdueRows = await readCustodies(ctx, {
    capability: ASSETS_VIEW,
    where: [eq(assetsCustody.state, 'open'), lt(assetsCustody.expectedReturn, today), ...(input.legalEntityId ? [eq(assetsCustody.legalEntityId, input.legalEntityId)] : [])],
  });
  const overdue = await custodyViews(ctx, overdueRows.filter(row => !lined.has(row.id)));
  const claimed = (line: { claimedBy: string | null }) => !input.mine || (ctx.actor.kind === 'user' && line.claimedBy === ctx.actor.userId);
  return { provide: provide.filter(claimed), returns: returns.filter(claimed), overdue, terms, requests, occurrences };
});

/** How many lines wait in each section, for the Home card: counts over the viewer's population, no rows read. */
export const queueCounts = defineQuery('assets.queueCounts', async (ctx, _input: Record<string, never>): Promise<{ provide: number; returns: number; occurrences: number }> => {
  const of = ctx.organization.id;
  const count = sql<number>`count(*)::int`;
  const [provide] = await ctx.tx.select({ count }).from(assetsProvision)
    .where(and(eq(assetsProvision.organizationId, of), inArray(assetsProvision.state, ['planned', 'reserved']), await holderPopulation(ctx, ASSETS_VIEW, assetsProvision)));
  const [due] = await ctx.tx.select({ count }).from(assetsReturnDue)
    .where(and(eq(assetsReturnDue.organizationId, of), inArray(assetsReturnDue.state, ['open', 'dispatched']), await holderPopulation(ctx, ASSETS_VIEW, assetsReturnDue)));
  const [occurrences] = await ctx.tx.select({ count }).from(assetsOccurrence)
    .where(and(eq(assetsOccurrence.organizationId, of), isNull(assetsOccurrence.outcome), await holderPopulation(ctx, ASSETS_VIEW, assetsOccurrence)));
  return { provide: provide?.count ?? 0, returns: due?.count ?? 0, occurrences: occurrences?.count ?? 0 };
});
