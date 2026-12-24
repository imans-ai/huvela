/**
 * Work Access records (ADR 0084, ADR 0085). One relationship's access to one Work Resource at a
 * level, with separate facts: requested; approved (the line manager through the Request Type
 * `assets.access_request`, the resource owner in place, both, or neither as the resource says);
 * activated, which a person or a provider confirms and which is refused while the relationship is
 * not Cleared to Start; removal requested for an instant; removal confirmed; or removal failed,
 * which stays open until resolved. Nothing is called removed before a confirmation. Where one
 * account serves two relationships, the screen says so and only this relationship's entitlement is
 * removed.
 *
 * Requests: `huvela.assets.request` (the person, their manager). Fulfilment: `huvela.work_access.fulfil`
 * over the relationship. Every write goes through the access module.
 */
import { and, eq, ne } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, isDemoLoad } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import { cancel, schedule } from '../../../kernel/scheduler';
import { isDemoOrganization } from '../../../kernel/seeding';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { noPermission, notFound, refuse } from '../equipment/errors';
import { authorizeHolder, relationshipAnchors } from '../equipment/holders';
import { actorId, text } from '../equipment/shared';
import { type OwnerApproval, type WorkAccessState, approvalsOf, fullyApproved, may } from './domain/model';
import { workAccessActivated, workAccessRemovalFailed, workAccessRemoved } from './events';
import { ASSETS_REQUEST, WORK_ACCESS_FULFIL, WORK_ACCESS_PAGE, workAccessKind } from './kinds';
import { accessActiveType, accessCustodiansOf, accessQueueType, ownerApprovalType } from './notices';
import { type ProvisionedAccess, clearedToStart, provisionerFor } from './ports';
import { type WorkResourceRow, findWorkResource } from './resources';
import { assetsWorkAccess } from './schema';
import { accessReviewDueWork, removalDueWork } from './work-kinds';

export const ACCESS_REQUEST_TYPE = 'assets.access_request';

export type WorkAccessRow = typeof assetsWorkAccess.$inferSelect;

export const accessSubject = (row: Pick<WorkAccessRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: workAccessKind,
  id: row.id,
  personId: row.personId,
  employmentRelationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
});

const today = (ctx: OperationContext) => Instant.inZone(ctx.clock.now(), TimeZone.utc).date;
const provisioned = (row: WorkAccessRow): ProvisionedAccess => ({ accessId: row.id, relationshipId: row.relationshipId, workResourceId: row.workResourceId, level: row.level, accountIdentifier: row.accountIdentifier });
const removalKey = (id: Id, version: number) => `removal:${id}:${version}`;
export const reviewKey = (id: Id, date: LocalDate) => `access-review:${id}:${date}`;

export async function findAccess(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<WorkAccessRow> {
  const query = ctx.tx.select().from(assetsWorkAccess).where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('work_access');
  return row;
}

async function move(ctx: CommandContext, row: WorkAccessRow, state: WorkAccessState, values: Partial<typeof assetsWorkAccess.$inferInsert>, reason?: string): Promise<WorkAccessRow> {
  const [updated] = await ctx.tx.update(assetsWorkAccess).set({ state, ...values, version: row.version + 1 })
    .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: `assets.work_access.${state}`,
    subject: accessSubject(row),
    ...(reason ? { reason } : {}),
    changes: [{ table: assetsWorkAccess, id: row.id, fields: [{ column: assetsWorkAccess.state, from: row.state, to: state }] }],
  });
  return updated!;
}

async function tellCustodians(ctx: CommandContext, row: WorkAccessRow, resource: WorkResourceRow, section: string): Promise<void> {
  const recipients = await accessCustodiansOf(ctx, { legalEntityId: row.legalEntityId, relationshipId: row.relationshipId, namedPersonId: resource.custodianPersonId });
  if (recipients.length > 0) await emit(ctx, { type: accessQueueType, recipients, subject: noticeSubject(row), params: { section }, key: `assets.access.${section}:${row.id}:${row.version}` });
}

const noticeSubject = (row: WorkAccessRow) => ({ ...accessSubject(row), relationshipId: row.relationshipId });

/** Approves a request whose approvals are all in: the provider is asked, and the Custodian sees the line. */
async function approveAccess(ctx: CommandContext, row: WorkAccessRow): Promise<WorkAccessRow> {
  const resource = await findWorkResource(ctx, row.workResourceId);
  const approved = await move(ctx, row, 'approved', { approvedAt: ctx.clock.now() });
  if (resource.provisionerKey === 'manual') await provisionerFor('manual').grant(ctx, provisioned(approved));
  else if (approved.accountIdentifier && await clearedToStart(ctx, { relationshipId: row.relationshipId, date: today(ctx) }) === 'yes') {
    const answer = await provisionerFor(resource.provisionerKey).grant(ctx, provisioned(approved));
    if (answer === 'active') return recordActivation(ctx, approved, { accountIdentifier: approved.accountIdentifier, evidenceDocumentIds: [], byProvider: true });
  }
  await tellCustodians(ctx, approved, resource, 'grant');
  return approved;
}

async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await findAccess(ctx, resolution.subject.id, { lock: true }).catch(() => null);
  if (!row || row.state !== 'requested') return;
  if (resolution.state === 'approved') {
    const [marked] = await ctx.tx.update(assetsWorkAccess).set({ managerApproved: true, version: row.version + 1 })
      .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.id, row.id))).returning();
    const resource = await findWorkResource(ctx, row.workResourceId);
    if (fullyApproved({ managerApproved: true, ownerApproval: marked!.ownerApproval, approval: resource.approval })) await approveAccess(ctx, marked!);
    else await recordAuditEvent(ctx, { action: 'assets.work_access.manager_approved', subject: accessSubject(row) });
  }
  else if (resolution.state === 'rejected') await move(ctx, row, 'rejected', {});
  else if (resolution.state === 'withdrawn' || resolution.state === 'expired' || resolution.state === 'cancelled') await move(ctx, row, 'cancelled', {});
}

export const accessRequestType = defineRequestType({
  key: ACCESS_REQUEST_TYPE,
  labelKey: 'huvela.assets.work_access.request_type',
  subjectKind: workAccessKind,
  facts: { resource_kind: 'code', level: 'text' },
  defaultRoute: {
    stages: [
      {
        key: 'manager',
        label: 'huvela.assets.work_access.stages.manager',
        approvers: [{ kind: 'line_manager', level: 1 }],
        quorum: { kind: 'any' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
  },
  link: () => WORK_ACCESS_PAGE,
  onResolved,
});

export interface RequestAccessInput {
  readonly relationshipId: Id;
  readonly workResourceId: Id;
  readonly level: string;
  readonly accountIdentifier?: string | null;
}

/**
 * Opens a Work Access and routes it. `preApproved` (a Kit line run by a Journey Action: the
 * Organization's configuration already decided it) skips the approvals.
 */
export async function openAccess(ctx: CommandContext, input: RequestAccessInput & { readonly journeyRef?: string | null; readonly preApproved?: boolean; readonly newId?: Id }): Promise<WorkAccessRow> {
  const resource = await findWorkResource(ctx, input.workResourceId);
  if (!resource.active) throw refuse('invalid_input', 'resource_inactive', ['workResourceId']);
  const level = input.level.trim();
  if (!resource.levels.some(item => item.code === level)) throw refuse('invalid_input', 'level_unknown', ['level']);
  const anchors = await relationshipAnchors(ctx, input.relationshipId, today(ctx));
  if (resource.legalEntityIds.length > 0 && !resource.legalEntityIds.includes(anchors.legalEntityId)) throw refuse('invalid_input', 'resource_not_for_entity', ['workResourceId']);
  const [open] = await ctx.tx.select({ id: assetsWorkAccess.id }).from(assetsWorkAccess)
    .where(and(
      eq(assetsWorkAccess.organizationId, ctx.organization.id),
      eq(assetsWorkAccess.relationshipId, input.relationshipId),
      eq(assetsWorkAccess.workResourceId, resource.id),
      ne(assetsWorkAccess.state, 'removed'),
      ne(assetsWorkAccess.state, 'rejected'),
      ne(assetsWorkAccess.state, 'cancelled'),
    ));
  if (open) throw refuse('domain_rule_violated', 'access_already_open', ['workResourceId']);
  const needs = input.preApproved ? { manager: false, owner: false } : approvalsOf(resource.approval);
  const ownerApproval: OwnerApproval = needs.owner ? 'pending' : 'not_needed';
  const [row] = await ctx.tx.insert(assetsWorkAccess).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    relationshipId: input.relationshipId,
    personId: anchors.personId,
    legalEntityId: anchors.legalEntityId,
    workResourceId: resource.id,
    level,
    accountIdentifier: text(input.accountIdentifier),
    state: 'requested',
    requestedAt: ctx.clock.now(),
    managerApproved: !needs.manager,
    ownerApproval,
    journeyRef: input.journeyRef ?? null,
    requestedBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.work_access.requested',
    subject: accessSubject(row!),
    changes: [{ table: assetsWorkAccess, id: row!.id, fields: [{ column: assetsWorkAccess.workResourceId, to: resource.id }, { column: assetsWorkAccess.level, to: level }] }],
  });
  if (!needs.manager && !needs.owner) return approveAccess(ctx, row!);
  if (needs.manager) {
    const opened = await openCase(ctx, {
      requestType: ACCESS_REQUEST_TYPE,
      subject: { kind: workAccessKind, id: row!.id, personId: anchors.personId, relationshipId: input.relationshipId, legalEntityId: anchors.legalEntityId },
      revision: String(row!.version),
      facts: { resource_kind: resource.kind, level },
    });
    if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_decider');
    await ctx.tx.update(assetsWorkAccess).set({ approvalCaseId: opened.caseId })
      .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.id, row!.id)));
  }
  if (needs.owner && resource.ownerPersonId) {
    await emit(ctx, { type: ownerApprovalType, recipients: [{ personId: resource.ownerPersonId }], subject: noticeSubject(row!), key: `assets.access_owner:${row!.id}` });
  }
  return findAccess(ctx, row!.id);
}

export const requestAccess = defineCommand('assets.requestAccess', async (ctx, input: RequestAccessInput): Promise<{ id: Id; state: WorkAccessState }> => {
  if (!ctx.can(ASSETS_REQUEST)) throw noPermission(ASSETS_REQUEST);
  const anchors = await relationshipAnchors(ctx, input.relationshipId, today(ctx));
  await authorizeHolder(ctx, ASSETS_REQUEST, { personId: anchors.personId, relationshipId: input.relationshipId, legalEntityId: anchors.legalEntityId });
  const row = await openAccess(ctx, input);
  return { id: row.id, state: row.state };
});

/** The resource owner decides their part of a request. */
export const decideAsOwner = defineCommand('assets.decideAccessAsOwner', async (ctx, input: { accessId: Id; approve: boolean; reason?: string | null }): Promise<{ id: Id; state: WorkAccessState }> => {
  if (!ctx.can('huvela.work_access.review')) throw noPermission('huvela.work_access.review');
  const row = await findAccess(ctx, input.accessId, { lock: true });
  ctx.expectVersion(row.version);
  const resource = await findWorkResource(ctx, row.workResourceId);
  const me = await linkedPersonOf(ctx);
  if (me === null || resource.ownerPersonId !== me) throw noPermission('huvela.work_access.review');
  if (me === row.personId) throw refuse('domain_rule_violated', 'own_request');
  if (row.state !== 'requested' || row.ownerApproval !== 'pending') throw refuse('domain_rule_violated', 'access_not_pending');
  if (!input.approve) {
    const rejected = await move(ctx, row, 'rejected', { ownerApproval: 'rejected' }, text(input.reason) ?? undefined);
    return { id: rejected.id, state: rejected.state };
  }
  const [marked] = await ctx.tx.update(assetsWorkAccess).set({ ownerApproval: 'approved', version: row.version + 1 })
    .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: 'assets.work_access.owner_approved', subject: accessSubject(row) });
  if (fullyApproved({ managerApproved: marked!.managerApproved, ownerApproval: 'approved', approval: resource.approval })) {
    const approved = await approveAccess(ctx, marked!);
    return { id: approved.id, state: approved.state };
  }
  return { id: marked!.id, state: marked!.state };
});

async function recordActivation(ctx: CommandContext, row: WorkAccessRow, input: { accountIdentifier: string; evidenceDocumentIds: readonly Id[]; byProvider: boolean; activatedAt?: Instant }): Promise<WorkAccessRow> {
  const resource = await findWorkResource(ctx, row.workResourceId);
  const nextReviewOn = resource.reviewIntervalDays ? LocalDate.addDays(today(ctx), resource.reviewIntervalDays) : null;
  const active = await move(ctx, row, 'active', {
    accountIdentifier: input.accountIdentifier,
    activatedAt: input.activatedAt ?? ctx.clock.now(),
    activatedBy: input.byProvider ? `provider:${resource.provisionerKey}` : actorId(ctx),
    evidenceDocumentIds: [...new Set([...row.evidenceDocumentIds, ...input.evidenceDocumentIds])],
    removalFailedAt: null,
    failureNote: null,
    nextReviewOn,
  });
  if (nextReviewOn) {
    await schedule(ctx, accessReviewDueWork, {
      subject: { kind: workAccessKind, id: row.id },
      key: reviewKey(row.id, nextReviewOn),
      due: { date: nextReviewOn, timeZone: TimeZone.utc },
      payload: { accessId: row.id },
    });
  }
  await publish(ctx, workAccessActivated, {
    subject: { kind: workAccessKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { accessId: row.id, relationshipId: row.relationshipId, workResourceId: row.workResourceId },
  });
  await emit(ctx, { type: accessActiveType, recipients: [{ personId: row.personId }], subject: noticeSubject(row), key: `assets.access_active:${row.id}:${active.version}` });
  return active;
}

/** Confirms that the access exists: refused while the relationship is not Cleared to Start. */
async function writeActivation(ctx: CommandContext, input: { accessId: Id; accountIdentifier?: string | null; evidenceDocumentIds?: readonly Id[] }): Promise<WorkAccessRow> {
  const row = await findAccess(ctx, input.accessId, { lock: true });
  await authorizeHolder(ctx, WORK_ACCESS_FULFIL, row);
  ctx.expectVersion(row.version);
  if (!may('activate', row.state)) throw refuse('domain_rule_violated', 'access_not_approved');
  const identifier = text(input.accountIdentifier) ?? row.accountIdentifier;
  if (identifier === null) throw refuse('invalid_input', 'account_identifier_required', ['accountIdentifier']);
  if (await clearedToStart(ctx, { relationshipId: row.relationshipId, date: today(ctx) }) !== 'yes') throw refuse('domain_rule_violated', 'not_cleared_to_start');
  return recordActivation(ctx, row, { accountIdentifier: identifier, evidenceDocumentIds: input.evidenceDocumentIds ?? [], byProvider: false });
}

/** Seed a fictional grant already confirmed outside the story, not a live activation. */
export async function recordDemoAccess(ctx: CommandContext, input: { accessId: Id; accountIdentifier: string; activatedAt: Instant }): Promise<WorkAccessRow> {
  if (!isDemoLoad(ctx.operation) || !await isDemoOrganization(ctx)) throw noPermission(WORK_ACCESS_FULFIL);
  const row = await findAccess(ctx, input.accessId, { lock: true });
  if (row.state !== 'approved') throw refuse('domain_rule_violated', 'access_not_approved');
  return recordActivation(ctx, row, { ...input, evidenceDocumentIds: [], byProvider: false });
}

export const activate = defineCommand('assets.activateAccess', async (ctx, input: { accessId: Id; accountIdentifier?: string | null; evidenceDocumentIds?: readonly Id[] }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(WORK_ACCESS_FULFIL)) throw noPermission(WORK_ACCESS_FULFIL);
  const row = await writeActivation(ctx, input);
  return { id: row.id, version: row.version };
});

/**
 * Requests the removal for an instant (default now): the provider is asked when it falls due, and
 * the Custodian's queue shows it until someone confirms it or reports that it failed.
 */
export async function writeRemovalRequest(ctx: CommandContext, input: { accessId: Id; at?: Instant | null; reason: string; journeyRef?: string | null; authorized?: boolean }): Promise<WorkAccessRow> {
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await findAccess(ctx, input.accessId, { lock: true });
  // A reviewer's answer and a Journey Action come here already authorised by their own command.
  if (!input.authorized) {
    await authorizeHolder(ctx, WORK_ACCESS_FULFIL, row);
    ctx.expectVersion(row.version);
  }
  if (row.state === 'requested' || row.state === 'approved') {
    return move(ctx, row, 'cancelled', {}, reason);
  }
  if (!may('requestRemoval', row.state)) throw refuse('domain_rule_violated', 'access_not_active');
  const at = input.at ?? ctx.clock.now();
  const updated = await move(ctx, row, 'removal_requested', {
    removeAt: at,
    removalReason: reason,
    removalRequestedBy: actorId(ctx),
    nextReviewOn: null,
    removalFailedAt: null,
    failureNote: null,
    ...(input.journeyRef ? { journeyRef: input.journeyRef } : {}),
  }, reason);
  if (row.nextReviewOn) await cancel(ctx, accessReviewDueWork, { key: reviewKey(row.id, row.nextReviewOn) });
  await schedule(ctx, removalDueWork, { subject: { kind: workAccessKind, id: row.id }, key: removalKey(row.id, updated.version), due: at, payload: { accessId: row.id } });
  return updated;
}

export const requestRemoval = defineCommand('assets.requestRemoval', async (ctx, input: { accessId: Id; at?: Instant | null; reason: string }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(WORK_ACCESS_FULFIL)) throw noPermission(WORK_ACCESS_FULFIL);
  const row = await writeRemovalRequest(ctx, input);
  return { id: row.id, version: row.version };
});

/** Confirms the removal: only now may anything say the access is removed (ADR 0085). */
export async function writeRemovalConfirmation(ctx: CommandContext, input: { accessId: Id; evidenceDocumentIds?: readonly Id[]; byProvider?: boolean }): Promise<WorkAccessRow> {
  const row = await findAccess(ctx, input.accessId, { lock: true });
  if (!input.byProvider) {
    await authorizeHolder(ctx, WORK_ACCESS_FULFIL, row);
    ctx.expectVersion(row.version);
  }
  if (!may('confirmRemoval', row.state)) throw refuse('domain_rule_violated', 'removal_not_requested');
  const removed = await move(ctx, row, 'removed', {
    removalConfirmedAt: ctx.clock.now(),
    removalConfirmedBy: input.byProvider ? 'provider' : actorId(ctx),
    evidenceDocumentIds: [...new Set([...row.evidenceDocumentIds, ...(input.evidenceDocumentIds ?? [])])],
    nextReviewOn: null,
  });
  await publish(ctx, workAccessRemoved, {
    subject: { kind: workAccessKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { accessId: row.id, relationshipId: row.relationshipId, workResourceId: row.workResourceId },
  });
  return removed;
}

export const confirmRemoval = defineCommand('assets.confirmRemoval', async (ctx, input: { accessId: Id; evidenceDocumentIds?: readonly Id[] }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(WORK_ACCESS_FULFIL)) throw noPermission(WORK_ACCESS_FULFIL);
  const row = await writeRemovalConfirmation(ctx, input);
  return { id: row.id, version: row.version };
});

/** Records that the removal did not happen; the line stays open and visible until resolved. */
export async function writeRemovalFailure(ctx: CommandContext, input: { accessId: Id; note: string; byProvider?: boolean }): Promise<WorkAccessRow> {
  const note = text(input.note);
  if (note === null) throw refuse('invalid_input', 'note_required', ['note']);
  const row = await findAccess(ctx, input.accessId, { lock: true });
  if (!input.byProvider) {
    await authorizeHolder(ctx, WORK_ACCESS_FULFIL, row);
    ctx.expectVersion(row.version);
  }
  if (!may('reportFailure', row.state)) throw refuse('domain_rule_violated', 'removal_not_requested');
  const failed = await move(ctx, row, 'removal_failed', { removalFailedAt: ctx.clock.now(), failureNote: note });
  await publish(ctx, workAccessRemovalFailed, {
    subject: { kind: workAccessKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { accessId: row.id, relationshipId: row.relationshipId, workResourceId: row.workResourceId },
  });
  await tellCustodians(ctx, failed, await findWorkResource(ctx, row.workResourceId), 'removal_failed');
  return failed;
}

export const reportRemovalFailed = defineCommand('assets.reportRemovalFailed', async (ctx, input: { accessId: Id; note: string }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(WORK_ACCESS_FULFIL)) throw noPermission(WORK_ACCESS_FULFIL);
  const row = await writeRemovalFailure(ctx, input);
  return { id: row.id, version: row.version };
});

/** Takes a line to oneself in the queue. */
export const claimAccess = defineCommand('assets.claimAccess', async (ctx, input: { accessId: Id }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(WORK_ACCESS_FULFIL)) throw noPermission(WORK_ACCESS_FULFIL);
  const row = await findAccess(ctx, input.accessId, { lock: true });
  await authorizeHolder(ctx, WORK_ACCESS_FULFIL, row);
  ctx.expectVersion(row.version);
  const [updated] = await ctx.tx.update(assetsWorkAccess).set({ claimedBy: actorId(ctx), version: row.version + 1 })
    .where(and(eq(assetsWorkAccess.organizationId, ctx.organization.id), eq(assetsWorkAccess.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: 'assets.work_access.claimed', subject: accessSubject(row) });
  return { id: updated!.id, version: updated!.version };
});

/** The due work at a removal's instant: asks the provider and tells the Custodians. */
export async function onRemovalDue(ctx: CommandContext, accessId: Id): Promise<void> {
  const row = await findAccess(ctx, accessId).catch(() => null);
  if (!row || row.state !== 'removal_requested') return;
  const resource = await findWorkResource(ctx, row.workResourceId);
  const answer = await provisionerFor(resource.provisionerKey).revoke(ctx, provisioned(row));
  if (answer === 'removed') {
    await writeRemovalConfirmation(ctx, { accessId: row.id, byProvider: true });
    return;
  }
  if (answer === 'failed') {
    await writeRemovalFailure(ctx, { accessId: row.id, note: 'provider_refused', byProvider: true });
    return;
  }
  await tellCustodians(ctx, row, resource, 'remove');
  await recordAuditEvent(ctx, { action: 'assets.work_access.removal_due', subject: accessSubject(row) });
}
