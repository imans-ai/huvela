/**
 * Asset Requests: the person or their manager asks for an item, with a justification and, for a
 * replacement, the Custody it replaces. When the Asset Type requires approval, the Request Type
 * `assets.item_request` sends it to the line manager (level 1); otherwise no Approval Case opens
 * and a Provision line goes straight to the Custodian's queue. The area never computes an approver.
 */
import { and, desc, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase, withdrawCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { RequestState } from './domain/model';
import { noPermission, notFound, refuse } from './errors';
import { authorizeHolder, relationshipAnchors } from './holders';
import { findAssetType } from './inventory';
import { findCustody } from './deliveries';
import { ASSETS_REQUEST, MY_EQUIPMENT_PAGE, assetsToday, requestKind } from './kinds';
import { openProvisions } from './provisions';
import { assetsRequest } from './schema';
import { actorId, text } from './shared';

export const ITEM_REQUEST_TYPE = 'assets.item_request';

export type RequestRow = typeof assetsRequest.$inferSelect;

export const requestSubject = (row: Pick<RequestRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: requestKind,
  id: row.id,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});

export async function findRequest(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<RequestRow> {
  const query = ctx.tx.select().from(assetsRequest).where(and(eq(assetsRequest.organizationId, ctx.organization.id), eq(assetsRequest.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('asset_request');
  return row;
}

async function moveRequest(ctx: CommandContext, row: RequestRow, state: RequestState, values: Partial<typeof assetsRequest.$inferInsert> = {}): Promise<RequestRow> {
  const [updated] = await ctx.tx.update(assetsRequest).set({ state, ...values, version: row.version + 1 })
    .where(and(eq(assetsRequest.organizationId, ctx.organization.id), eq(assetsRequest.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: `assets.request.${state}`,
    subject: requestSubject(row),
    changes: [{ table: assetsRequest, id: row.id, fields: [{ column: assetsRequest.state, from: row.state, to: state }] }],
  });
  return updated!;
}

/** Approves a request: its Provision line goes to the Custodian's queue. */
async function approve(ctx: CommandContext, row: RequestRow): Promise<RequestRow> {
  const [provision] = await openProvisions(ctx, {
    relationshipId: row.relationshipId,
    origin: 'request',
    lines: [{ assetTypeId: row.assetTypeId, quantity: row.quantity }],
    requestId: row.id,
  });
  return moveRequest(ctx, row, 'approved', { provisionId: provision?.id ?? null });
}

async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await findRequest(ctx, resolution.subject.id, { lock: true }).catch(() => null);
  if (!row || row.state !== 'pending') return;
  if (resolution.state === 'approved') await approve(ctx, row);
  else if (resolution.state === 'rejected') await moveRequest(ctx, row, 'rejected');
  else if (resolution.state === 'withdrawn' || resolution.state === 'expired' || resolution.state === 'cancelled') await moveRequest(ctx, row, 'withdrawn');
}

export const itemRequestType = defineRequestType({
  key: ITEM_REQUEST_TYPE,
  labelKey: 'huvela.assets.equipment.request_type',
  subjectKind: requestKind,
  facts: { asset_type: 'code', quantity: 'number', replacement: 'boolean' },
  defaultRoute: {
    stages: [
      {
        key: 'manager',
        label: 'huvela.assets.equipment.stages.manager',
        approvers: [{ kind: 'line_manager', level: 1 }],
        quorum: { kind: 'any' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
  },
  link: () => MY_EQUIPMENT_PAGE,
  onResolved,
});

export interface RequestItemInput {
  readonly relationshipId: Id;
  readonly assetTypeId: Id;
  readonly quantity?: number | null;
  readonly justification: string;
  readonly replacesCustodyId?: Id | null;
}

/** Writes a request and routes it; the command and the demo seed come here. */
export async function writeRequest(ctx: CommandContext, input: RequestItemInput & { readonly newId?: Id }): Promise<RequestRow> {
  const justification = text(input.justification);
  if (justification === null) throw refuse('invalid_input', 'justification_required', ['justification']);
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw refuse('invalid_input', 'quantity_invalid', ['quantity']);
  const type = await findAssetType(ctx, input.assetTypeId);
  if (!type.active) throw refuse('invalid_input', 'asset_type_inactive', ['assetTypeId']);
  const anchors = await relationshipAnchors(ctx, input.relationshipId, assetsToday(ctx));
  if (input.replacesCustodyId) {
    const replaced = await findCustody(ctx, input.replacesCustodyId);
    if (replaced.relationshipId !== input.relationshipId) throw refuse('invalid_input', 'custody_of_another_holder', ['replacesCustodyId']);
  }
  const [row] = await ctx.tx.insert(assetsRequest).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    relationshipId: input.relationshipId,
    personId: anchors.personId,
    legalEntityId: anchors.legalEntityId,
    assetTypeId: type.id,
    quantity,
    justification,
    replacesCustodyId: input.replacesCustodyId ?? null,
    state: 'pending',
    requesterPersonId: await linkedPersonOf(ctx),
    requestedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.request.submitted',
    subject: requestSubject(row!),
    changes: [{ table: assetsRequest, id: row!.id, fields: [{ column: assetsRequest.assetTypeId, to: type.id }, { column: assetsRequest.quantity, to: quantity }, assetsRequest.justification] }],
  });
  if (!type.requiresApproval) return approve(ctx, row!);
  const opened = await openCase(ctx, {
    requestType: ITEM_REQUEST_TYPE,
    subject: { kind: requestKind, id: row!.id, personId: anchors.personId, relationshipId: input.relationshipId, legalEntityId: anchors.legalEntityId },
    revision: String(row!.version),
    facts: { asset_type: type.code, quantity, replacement: input.replacesCustodyId != null },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_decider');
  const [updated] = await ctx.tx.update(assetsRequest).set({ approvalCaseId: opened.caseId })
    .where(and(eq(assetsRequest.organizationId, ctx.organization.id), eq(assetsRequest.id, row!.id))).returning();
  return updated!;
}

/** The person (about their own relationship) or their manager asks for an item. */
export const requestItem = defineCommand('assets.requestItem', async (ctx, input: RequestItemInput): Promise<{ id: Id; state: RequestState }> => {
  if (!ctx.can(ASSETS_REQUEST)) throw noPermission(ASSETS_REQUEST);
  const anchors = await relationshipAnchors(ctx, input.relationshipId, assetsToday(ctx));
  await authorizeHolder(ctx, ASSETS_REQUEST, { personId: anchors.personId, relationshipId: input.relationshipId, legalEntityId: anchors.legalEntityId });
  const row = await writeRequest(ctx, input);
  return { id: row.id, state: row.state };
});

/** The requester withdraws a pending request; its Approval Case, if any, is withdrawn by the approvals module. */
export const withdrawRequest = defineCommand('assets.withdrawRequest', async (ctx, input: { requestId: Id }): Promise<{ id: Id; state: RequestState }> => {
  if (!ctx.can(ASSETS_REQUEST)) throw noPermission(ASSETS_REQUEST);
  const row = await findRequest(ctx, input.requestId, { lock: true });
  ctx.expectVersion(row.version);
  await authorizeHolder(ctx, ASSETS_REQUEST, row);
  if (row.state !== 'pending') throw refuse('domain_rule_violated', 'request_closed');
  if (row.approvalCaseId !== null) {
    // The case's resolution moves the request to `withdrawn` in this transaction.
    await withdrawCase(ctx, { caseId: row.approvalCaseId });
    const after = await findRequest(ctx, row.id);
    return { id: after.id, state: after.state };
  }
  const updated = await moveRequest(ctx, row, 'withdrawn');
  return { id: updated.id, state: updated.state };
});

/** The requests of a relationship, newest first (for the employee's page and the record tab). */
export async function requestsOfRelationships(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<RequestRow[]> {
  const rows: RequestRow[] = [];
  for (const relationshipId of relationshipIds) {
    rows.push(...await ctx.tx.select().from(assetsRequest)
      .where(and(eq(assetsRequest.organizationId, ctx.organization.id), eq(assetsRequest.relationshipId, relationshipId)))
      .orderBy(desc(assetsRequest.createdAt)));
  }
  return rows;
}
