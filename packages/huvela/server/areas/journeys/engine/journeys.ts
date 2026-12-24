/**
 * Journeys (ADR 0080, ADR 0083): one run of work for an Employment Relationship, keyed by its
 * trigger, resolved once and executed by the `tasks` kernel as a Checklist of its own. A Journey
 * changes no fact.
 *
 * - `openJourney(ctx, { kind, relationshipId, trigger, referenceDates, roles?, proposed? })`:
 *   idempotent on the trigger (the same trigger and kind return the Journey it opened). It resolves
 *   the run (`resolve`), opens a Checklist with the resolved items, one Task each, and binds the
 *   Journey Roles. A `proposed` Journey (`proposed: true`, unless its template opens at once) is a
 *   hidden Checklist: no Inbox item, no notification and no Journey Action started until
 *   `releaseJourney`. Opening starts every provided Journey Action and links its record to the
 *   Item's Task, which then completes by evidence `record`.
 * - `releaseJourney(ctx, { journeyId })`: `proposed → open`.
 * - `bindRole(ctx, { journeyId, role, personId })`: who holds a Journey Role (the buddy chosen
 *   later); its open Tasks go to them. The subject's role is fixed.
 * - `addTask(ctx, { journeyId, title, phase, owner, due?, reason })`: an ad hoc Task on one run.
 * - `waiveItem(ctx, { journeyId, itemKey, reasonClass, note, followUpOn? })`: a Waiver
 *   (`huvela.journeys.waive`): never by the subject or their line manager, never a Pack Block item
 *   marked `never`, a `held_outside` one only as held outside, never the subject's own required
 *   Acceptance; an `exception` opens a follow-up Task due on its date.
 * - `previewDateChange(ctx, { journeyId, referenceDates })` and `applyDateChange(ctx, { journeyId,
 *   referenceDates, reason })`: a Reference Date moves; open Tasks counting from it are recomputed,
 *   Statutory ones first in the preview, with what was or will be missed; the dates the Journey
 *   opened with are kept, so a postponement never hides a missed deadline.
 * - `cancelJourney(ctx, { journeyId, reason })`: open Tasks are cancelled, each started Journey
 *   Action is asked to reverse, done manual Tasks go to HR as a review; what needs a person becomes
 *   a reversal Task and the Journey stays `cancelling` until those are closed.
 *
 * Every command needs `huvela.journeys.manage` (a Waiver `huvela.journeys.waive`) and the viewer's
 * Grant must reach the relationship for a write. The other groups of the area call `startJourney`,
 * `releaseRun` and `cancelRun` from their own commands, which check their own Permissions.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf, linkedUserOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import {
  type ChecklistStatus, type Owner, type TaskItemDefinition, addTasks, bindParticipant, cancelChecklist, cancelTask, linkEvidence, openChecklist, previewReschedule,
  releaseChecklist, reschedule, waiveTask,
} from '../../../kernel/tasks';
import { LocalDate } from '../../../kernel/time';
import {
  type DueRule, type ItemClass, type ItemOwner, type JourneyKind, type JourneyState, REFERENCE_DATES, ROLE_NAME, SUBJECT_ROLE, type TriggerKind, type WaiverClass,
  primaryReference,
} from './domain/model';
import { type ItemMove, checkDateChange, classifyMoves, needsReversalTask, ownerRuleOf, reversalPlan, taskDueOf, taskItemOf } from './domain/plan';
import { journeyCancelled, journeyOpened } from './events';
import {
  FALLBACK_OWNER, JOURNEYS_MANAGE, JOURNEYS_WAIVE, ORIGIN_AREA, journeyKind, journeysToday, noPermission, notFound, refuse,
} from './kinds';
import { journeyAction } from './ports';
import { authorizeAbout, resolveRun } from './resolution';
import { journeysJourney, journeysJourneyItem, journeysJourneyRole } from './schema';

export type JourneyRow = typeof journeysJourney.$inferSelect;
export type ItemRow = typeof journeysJourneyItem.$inferSelect;

const ofOrganization = (ctx: OperationContext) => eq(journeysJourney.organizationId, ctx.organization.id);
const itemsOfOrganization = (ctx: OperationContext) => eq(journeysJourneyItem.organizationId, ctx.organization.id);

/** The audit subject of a Journey, with its anchors. */
export const auditSubject = (row: JourneyRow) => ({
  kind: journeyKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
});

export async function findJourney(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<JourneyRow> {
  const query = ctx.tx.select().from(journeysJourney).where(and(ofOrganization(ctx), eq(journeysJourney.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('journey');
  return row;
}

export async function itemsOf(ctx: OperationContext, journeyId: Id): Promise<ItemRow[]> {
  return ctx.tx.select().from(journeysJourneyItem).where(and(itemsOfOrganization(ctx), eq(journeysJourneyItem.journeyId, journeyId)));
}

async function updateItem(ctx: CommandContext, id: Id, values: Partial<ItemRow>): Promise<void> {
  await ctx.tx.update(journeysJourneyItem).set(values).where(and(itemsOfOrganization(ctx), eq(journeysJourneyItem.id, id)));
}

async function updateJourney(ctx: CommandContext, row: JourneyRow, values: Partial<JourneyRow>): Promise<JourneyRow> {
  const [after] = await ctx.tx.update(journeysJourney).set({ ...values, version: row.version + 1 })
    .where(and(ofOrganization(ctx), eq(journeysJourney.id, row.id))).returning();
  return after!;
}

const eventData = (row: JourneyRow) => ({ journeyId: row.id, kind: row.kind, relationshipId: row.relationshipId, triggerKind: row.triggerKind, triggerRef: row.triggerRef });

/** The Task of each key as the kernel left it: due day and owners. */
const entriesByKey = (status: ChecklistStatus) => new Map(status.tasks.map(entry => [entry.key, entry]));

export interface JourneyTrigger {
  readonly kind: TriggerKind;
  /** The record that started it (a Hiring Case, a Movement), or a reference HR gives for a manual one. */
  readonly ref: string;
}

export interface OpenJourneyInput {
  readonly kind: JourneyKind;
  readonly relationshipId: Id;
  readonly trigger: JourneyTrigger;
  /** The Reference Dates of the kind the run counts from; the primary one is required. */
  readonly referenceDates: Readonly<Record<string, LocalDate>>;
  /** Who holds each Journey Role from the start, by Person. */
  readonly roles?: Readonly<Record<string, Id>> | null;
  /** Use this version instead of selecting one. */
  readonly templateVersionId?: Id | null;
  /** Open it `proposed` (hidden) unless its template opens at once. */
  readonly proposed?: boolean;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

export interface OpenedJourney {
  readonly journeyId: Id;
  readonly state: JourneyState;
  /** `false` when the trigger had already opened it. */
  readonly created: boolean;
  readonly version: number;
}

const triggerKeyOf = (kind: JourneyKind, trigger: JourneyTrigger) => `${kind}:${trigger.kind}:${trigger.ref}`;

function checkReferenceDates(kind: JourneyKind, dates: Readonly<Record<string, LocalDate>>): Record<string, LocalDate> {
  const checked: Record<string, LocalDate> = {};
  for (const [name, value] of Object.entries(dates)) {
    if (!REFERENCE_DATES[kind].includes(name)) throw refuse('invalid_input', 'reference_unknown', ['referenceDates', name]);
    if (!LocalDate.is(value)) throw refuse('invalid_input', 'reference_date', ['referenceDates', name]);
    checked[name] = value;
  }
  if (!checked[primaryReference(kind)]) throw refuse('invalid_input', 'reference_required', ['referenceDates', primaryReference(kind)]);
  return checked;
}

async function checkHolders(ctx: OperationContext, roles: Readonly<Record<string, Id>>): Promise<void> {
  const entries = Object.entries(roles);
  for (const [role] of entries) {
    if (!ROLE_NAME.test(role) || role === SUBJECT_ROLE) throw refuse('invalid_input', 'role_name', ['roles', role]);
  }
  if (entries.length === 0) return;
  const names = await people(ctx).displayNames(ctx, { personIds: entries.map(([, personId]) => personId), purpose: 'everyday' });
  for (const [role, personId] of entries) {
    if (!names.has(personId)) throw refuse('invalid_input', 'role_holder_unknown', ['roles', role]);
  }
}

const ownerRoleOf = (owner: ItemOwner): string | null => (owner.kind === 'role' ? owner.role : null);

/** Starts the Journey Actions of the open Items that have a provider, linking each record to its Task. */
async function startActions(ctx: CommandContext, row: JourneyRow): Promise<void> {
  const byKey = new Map(row.snapshot.items.map(item => [item.key, item]));
  for (const item of await itemsOf(ctx, row.id)) {
    if (!item.actionKey || item.actionRef || item.taskState !== 'open') continue;
    const action = journeyAction(item.actionKey);
    if (!action) continue;
    const resolved = byKey.get(item.key);
    const params = resolved?.completion.kind === 'action' ? resolved.completion.params : {};
    const due = resolved?.due;
    const referenceDate = due?.kind === 'reference' ? row.referenceDates[due.reference] ?? null : row.referenceDates[primaryReference(row.kind)] ?? null;
    const ref = await action.start(ctx, { journeyId: row.id, itemKey: item.key, relationshipId: row.relationshipId, params, referenceDate });
    await linkEvidence(ctx, { taskId: item.taskId, evidence: { kind: 'record', recordKind: item.actionKey, ref } });
    await updateItem(ctx, item.id, { actionRef: ref });
  }
}

/** The Persons and Host Users a run's participants are, the subject first. */
async function participantsOf(ctx: OperationContext, subjectPersonId: Id, roles: Readonly<Record<string, Id>>): Promise<Record<string, Owner[]>> {
  const participants: Record<string, Owner[]> = { [SUBJECT_ROLE]: [{ personId: subjectPersonId, userId: await linkedUserOf(ctx, subjectPersonId) }] };
  for (const [role, personId] of Object.entries(roles)) participants[role] = [{ personId, userId: await linkedUserOf(ctx, personId) }];
  return participants;
}

/**
 * Opens a Journey for a trigger, or returns the one the trigger opened, without checking a
 * Permission: for this area's groups, inside their own commands.
 */
export async function startJourney(ctx: CommandContext, input: OpenJourneyInput): Promise<OpenedJourney> {
  const triggerKey = triggerKeyOf(input.kind, input.trigger);
  const [existing] = await ctx.tx.select().from(journeysJourney).where(and(ofOrganization(ctx), eq(journeysJourney.triggerKey, triggerKey)));
  if (existing) {
    await recordAuditEvent(ctx, { action: 'journeys.journey.open_repeated', subject: auditSubject(existing) });
    return { journeyId: existing.id, state: existing.state, created: false, version: existing.version };
  }
  if (!input.trigger.ref.trim() || input.trigger.ref.length > 200) throw refuse('invalid_input', 'trigger_ref', ['trigger', 'ref']);
  const referenceDates = checkReferenceDates(input.kind, input.referenceDates);
  const roles = input.roles ?? {};
  await checkHolders(ctx, roles);
  const primary = referenceDates[primaryReference(input.kind)]!;
  const resolution = await resolveRun(ctx, { kind: input.kind, templateVersionId: input.templateVersionId ?? null, relationshipId: input.relationshipId, date: primary, referenceDates });
  const { employment, snapshot } = resolution;
  const state: JourneyState = input.proposed && !resolution.autoOpen ? 'proposed' : 'open';
  const id = input.id ?? newId();
  const items = snapshot.items;
  // No template matched and the pack adds nothing: there is no run to open.
  if (items.length === 0) throw refuse('domain_rule_violated', 'nothing_to_do');
  const definition = {
    key: `${ORIGIN_AREA}.${input.kind}`,
    name: snapshot.template?.name ?? input.kind,
    nameKey: snapshot.template ? null : `huvela.journeys.engine.kinds.${input.kind}`,
    items: items.map(taskItemOf),
    fallback: FALLBACK_OWNER,
  };
  const status = await openChecklist(ctx, {
    definition,
    origin: { area: ORIGIN_AREA, ref: id },
    anchors: referenceDates,
    subject: { kind: journeyKind, id, personId: employment.personId, relationshipId: employment.relationshipId, legalEntityId: employment.legalEntityId },
    participants: await participantsOf(ctx, employment.personId, roles),
    hidden: state === 'proposed',
    on: primary,
  });
  const now = ctx.clock.now();
  const [row] = await ctx.tx.insert(journeysJourney).values({
    id,
    organizationId: ctx.organization.id,
    kind: input.kind,
    relationshipId: employment.relationshipId,
    personId: employment.personId,
    legalEntityId: employment.legalEntityId,
    triggerKind: input.trigger.kind,
    triggerRef: input.trigger.ref,
    triggerKey,
    templateVersionId: snapshot.template?.versionId ?? null,
    needsTemplate: snapshot.needsTemplate,
    packCode: snapshot.pack.code,
    packRelease: snapshot.pack.release,
    snapshot,
    referenceDates,
    originalReferenceDates: referenceDates,
    state,
    checklistId: status.listId,
    openedAt: now,
    openedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    releasedAt: state === 'open' ? now : null,
  }).returning();
  const entries = entriesByKey(status);
  const itemIds: Id[] = [];
  for (const item of items) {
    const entry = entries.get(item.key)!;
    const [inserted] = await ctx.tx.insert(journeysJourneyItem).values({
      organizationId: ctx.organization.id,
      journeyId: id,
      key: item.key,
      phase: item.phase,
      itemClass: item.class,
      required: item.required,
      origin: item.origin,
      waiver: item.waiver,
      applicability: item.applicability,
      actionKey: item.completion.kind === 'action' && item.actionSupported ? item.completion.action : null,
      taskId: entry.taskId,
      title: item.title,
      titleKey: item.titleKey ?? null,
      ownerRole: ownerRoleOf(item.owner),
      owners: entry.owners,
      dueOn: entry.dueOn,
      originalDueOn: entry.dueOn,
    }).returning({ id: journeysJourneyItem.id });
    itemIds.push(inserted!.id);
  }
  const roleIds: Id[] = [];
  for (const [role, personId] of Object.entries(roles)) {
    const [bound] = await ctx.tx.insert(journeysJourneyRole).values({
      organizationId: ctx.organization.id, journeyId: id, role, holderPersonId: personId, boundBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null, boundAt: now,
    }).returning({ id: journeysJourneyRole.id });
    roleIds.push(bound!.id);
  }
  if (state === 'open') {
    await startActions(ctx, row!);
    await publish(ctx, journeyOpened, { subject: { kind: journeyKind, id }, legalEntityId: employment.legalEntityId, data: eventData(row!) });
  }
  await recordAuditEvent(ctx, {
    action: 'journeys.journey.opened',
    subject: auditSubject(row!),
    changes: [
      { table: journeysJourney, id, fields: [journeysJourney.kind, journeysJourney.triggerKind, { column: journeysJourney.state, to: state }, journeysJourney.templateVersionId] },
      ...itemIds.map(itemId => ({ table: journeysJourneyItem, id: itemId, fields: [journeysJourneyItem.key, journeysJourneyItem.taskId] })),
      ...roleIds.map(roleId => ({ table: journeysJourneyRole, id: roleId, fields: [journeysJourneyRole.role, journeysJourneyRole.holderPersonId] })),
    ],
  });
  return { journeyId: id, state, created: true, version: row!.version };
}

async function employmentOf(ctx: OperationContext, relationshipId: Id): Promise<EmploymentFacts> {
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) throw notFound('employment_relationship');
  return employment;
}

function requireManage(ctx: OperationContext): void {
  if (!ctx.can(JOURNEYS_MANAGE)) throw noPermission(JOURNEYS_MANAGE);
}

/** Locks a Journey for a command by HR: its Permission, the Grant over its relationship, the version sent. */
async function lockForManage(ctx: CommandContext, journeyId: Id): Promise<JourneyRow> {
  requireManage(ctx);
  const row = await findJourney(ctx, journeyId, { lock: true });
  await authorizeAbout(ctx, JOURNEYS_MANAGE, await employmentOf(ctx, row.relationshipId));
  ctx.expectVersion(row.version);
  return row;
}

function assertRunning(row: JourneyRow): void {
  if (row.state !== 'open' && row.state !== 'proposed') throw refuse('domain_rule_violated', 'journey_not_open');
}

export const openJourney = defineCommand('journeys.openJourney', async (ctx, input: OpenJourneyInput): Promise<OpenedJourney> => {
  requireManage(ctx);
  await authorizeAbout(ctx, JOURNEYS_MANAGE, await employmentOf(ctx, input.relationshipId));
  return startJourney(ctx, input);
});

/** Releases a `proposed` Journey (for this area's groups, inside their own commands). */
export async function releaseRun(ctx: CommandContext, row: JourneyRow): Promise<JourneyRow> {
  if (row.state !== 'proposed') throw refuse('domain_rule_violated', 'journey_not_proposed');
  await releaseChecklist(ctx, { listId: row.checklistId });
  const after = await updateJourney(ctx, row, { state: 'open', releasedAt: ctx.clock.now() });
  await startActions(ctx, after);
  await publish(ctx, journeyOpened, { subject: { kind: journeyKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(after) });
  await recordAuditEvent(ctx, {
    action: 'journeys.journey.released',
    subject: auditSubject(row),
    changes: [{ table: journeysJourney, id: row.id, fields: [{ column: journeysJourney.state, from: 'proposed', to: 'open' }] }],
  });
  return after;
}

export interface JourneyChanged {
  readonly journeyId: Id;
  readonly state: JourneyState;
  readonly version: number;
}

const changed = (row: JourneyRow): JourneyChanged => ({ journeyId: row.id, state: row.state, version: row.version });

export const releaseJourney = defineCommand('journeys.releaseJourney', async (ctx, input: { journeyId: Id }): Promise<JourneyChanged> => {
  const row = await lockForManage(ctx, input.journeyId);
  return changed(await releaseRun(ctx, row));
});

export interface BindRoleInput {
  readonly journeyId: Id;
  readonly role: string;
  readonly personId: Id;
}

export const bindRole = defineCommand('journeys.bindRole', async (ctx, input: BindRoleInput): Promise<JourneyChanged> => {
  const row = await lockForManage(ctx, input.journeyId);
  return changed(await bindHolder(ctx, row, input));
});

/**
 * Binds a Journey Role to a Person on a running Journey without checking a Permission: for this
 * area's groups, inside their own commands (the manager's "choose a buddy").
 */
export async function bindHolder(ctx: CommandContext, row: JourneyRow, input: Omit<BindRoleInput, 'journeyId'>): Promise<JourneyRow> {
  assertRunning(row);
  if (!ROLE_NAME.test(input.role) || input.role === SUBJECT_ROLE) throw refuse('invalid_input', 'role_name', ['role']);
  if (input.personId === row.personId) throw refuse('invalid_input', 'role_holder_subject', ['personId']);
  const status = await bindParticipant(ctx, { listId: row.checklistId, role: input.role, personId: input.personId });
  const now = ctx.clock.now();
  await ctx.tx.update(journeysJourneyRole).set({ endedAt: now })
    .where(and(eq(journeysJourneyRole.organizationId, ctx.organization.id), eq(journeysJourneyRole.journeyId, row.id), eq(journeysJourneyRole.role, input.role)));
  const [bound] = await ctx.tx.insert(journeysJourneyRole).values({
    organizationId: ctx.organization.id, journeyId: row.id, role: input.role, holderPersonId: input.personId, boundBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null, boundAt: now,
  }).returning();
  const entries = entriesByKey(status);
  const rebound: Id[] = [];
  for (const item of await itemsOf(ctx, row.id)) {
    const entry = entries.get(item.key);
    if (!entry || item.taskState !== 'open' || JSON.stringify(entry.owners) === JSON.stringify(item.owners)) continue;
    await updateItem(ctx, item.id, { owners: entry.owners });
    rebound.push(item.id);
  }
  const after = await updateJourney(ctx, row, {});
  await recordAuditEvent(ctx, {
    action: 'journeys.journey.role_bound',
    subject: auditSubject(row),
    changes: [
      { table: journeysJourneyRole, id: bound!.id, fields: [{ column: journeysJourneyRole.role, to: input.role }, journeysJourneyRole.holderPersonId] },
      ...rebound.map(id => ({ table: journeysJourneyItem, id, fields: [journeysJourneyItem.owners] })),
    ],
  });
  return after;
}

export interface AddTaskInput {
  readonly journeyId: Id;
  readonly title: string;
  readonly phase: string;
  readonly owner: ItemOwner;
  readonly due?: DueRule | null;
  readonly reason: string;
}

/** A Task added to a running Journey, with what its item records. */
interface NewItem {
  readonly definition: TaskItemDefinition;
  readonly phase: string;
  readonly itemClass: ItemClass;
  readonly origin: 'ad_hoc' | 'reversal';
  readonly ownerRole: string | null;
  readonly aboutItem?: string | null;
  readonly followUpOn?: LocalDate | null;
}

/** Adds Tasks to a running Journey and mirrors them as items. */
async function addItems(ctx: CommandContext, row: JourneyRow, items: readonly NewItem[], reason: string): Promise<Id[]> {
  if (items.length === 0) return [];
  const status = await addTasks(ctx, { listId: row.checklistId, items: items.map(item => item.definition), reason });
  const entries = entriesByKey(status);
  const ids: Id[] = [];
  for (const item of items) {
    const entry = entries.get(item.definition.key)!;
    const [inserted] = await ctx.tx.insert(journeysJourneyItem).values({
      organizationId: ctx.organization.id,
      journeyId: row.id,
      key: item.definition.key,
      phase: item.phase,
      itemClass: item.itemClass,
      required: true,
      origin: item.origin,
      applicability: 'included',
      taskId: entry.taskId,
      title: item.definition.title,
      titleKey: item.definition.titleKey ?? null,
      ownerRole: item.ownerRole,
      owners: entry.owners,
      dueOn: entry.dueOn,
      originalDueOn: entry.dueOn,
      aboutItem: item.aboutItem ?? null,
      followUpOn: item.followUpOn ?? null,
    }).returning({ id: journeysJourneyItem.id });
    ids.push(inserted!.id);
  }
  return ids;
}

/** The audit changes of items added to a Journey. */
const addedChanges = (ids: readonly Id[]) => ids.map(id => ({ table: journeysJourneyItem, id, fields: [journeysJourneyItem.key, journeysJourneyItem.origin] }));

/** The next free key with a prefix among a Journey's items. */
function nextKey(prefix: string, taken: readonly ItemRow[]): string {
  const keys = new Set(taken.map(item => item.key));
  for (let n = 1; ; n += 1) if (!keys.has(`${prefix}_${n}`)) return `${prefix}_${n}`;
}

export const addTask = defineCommand('journeys.addTask', async (ctx, input: AddTaskInput): Promise<JourneyChanged> => {
  const row = await lockForManage(ctx, input.journeyId);
  if (row.state !== 'open') throw refuse('domain_rule_violated', 'journey_not_open');
  const title = input.title.trim();
  if (!title || title.length > 200) throw refuse('invalid_input', 'item_title', ['title']);
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (!row.snapshot.phases.some(phase => phase.key === input.phase)) throw refuse('invalid_input', 'item_phase', ['phase']);
  if (input.owner.kind === 'role' && !ROLE_NAME.test(input.owner.role)) throw refuse('invalid_input', 'owner_role', ['owner', 'role']);
  const due = input.due ?? null;
  if (due?.kind === 'reference' && !(due.reference in row.referenceDates)) throw refuse('invalid_input', 'due_reference', ['due', 'reference']);
  const items = await itemsOf(ctx, row.id);
  if (due?.kind === 'after_item' && !items.some(item => item.key === due.item)) throw refuse('invalid_input', 'due_unknown_item', ['due', 'item']);
  const key = nextKey('adhoc', items);
  const definition: TaskItemDefinition = { key, title, owner: ownerRuleOf(input.owner), due: due ? taskDueOf(due) : null, evidence: { kind: 'confirmation' } };
  const added = await addItems(ctx, row, [{ definition, phase: input.phase, itemClass: 'operational', origin: 'ad_hoc', ownerRole: ownerRoleOf(input.owner) }], reason);
  const after = await updateJourney(ctx, row, {});
  await recordAuditEvent(ctx, {
    action: 'journeys.journey.task_added',
    subject: auditSubject(row),
    reason,
    changes: addedChanges(added),
  });
  return changed(after);
});

export interface WaiveItemInput {
  readonly journeyId: Id;
  readonly itemKey: string;
  readonly reasonClass: WaiverClass;
  readonly note: string;
  /** For `exception`: the day the follow-up Task is due. */
  readonly followUpOn?: LocalDate | null;
}

/**
 * Whether the viewer is the subject of the Journey or the subject's line manager, today or on the
 * primary Reference Date (a newcomer has a manager only from their start).
 */
async function isSubjectOrManager(ctx: OperationContext, row: JourneyRow): Promise<boolean> {
  const me = await linkedPersonOf(ctx);
  if (me === null) return false;
  if (me === row.personId) return true;
  const days = [journeysToday(ctx), row.referenceDates[primaryReference(row.kind)]].filter((value): value is LocalDate => value !== undefined);
  for (const on of new Set(days)) {
    const manager = await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on });
    if (manager.relationshipId && (await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }))?.personId === me) return true;
  }
  return false;
}

export const waiveItem = defineCommand('journeys.waiveItem', async (ctx, input: WaiveItemInput): Promise<JourneyChanged> => {
  if (!ctx.can(JOURNEYS_WAIVE)) throw noPermission(JOURNEYS_WAIVE);
  const row = await findJourney(ctx, input.journeyId, { lock: true });
  await authorizeAbout(ctx, JOURNEYS_WAIVE, await employmentOf(ctx, row.relationshipId));
  ctx.expectVersion(row.version);
  if (row.state !== 'open') throw refuse('domain_rule_violated', 'journey_not_open');
  if (await isSubjectOrManager(ctx, row)) throw refuse('no_access', 'waiver_own_journey');
  const note = input.note.trim();
  if (!note) throw refuse('invalid_input', 'note_required', ['note']);
  const items = await itemsOf(ctx, row.id);
  const item = items.find(candidate => candidate.key === input.itemKey);
  if (!item) throw notFound('journey_item');
  if (item.taskState !== 'open') throw refuse('domain_rule_violated', 'item_not_open');
  if (item.waiver === 'never') throw refuse('domain_rule_violated', 'waiver_never');
  if (item.waiver === 'held_outside' && input.reasonClass !== 'held_outside') throw refuse('invalid_input', 'waiver_held_outside_only', ['reasonClass']);
  const resolved = row.snapshot.items.find(candidate => candidate.key === item.key);
  if (resolved && resolved.completion.kind === 'acceptance' && resolved.required && resolved.owner.kind === 'role' && resolved.owner.role === SUBJECT_ROLE) {
    throw refuse('domain_rule_violated', 'waiver_subject_acceptance');
  }
  const today = journeysToday(ctx);
  let followUpOn: LocalDate | null = null;
  if (input.reasonClass === 'exception') {
    if (!input.followUpOn || !LocalDate.is(input.followUpOn) || LocalDate.compare(input.followUpOn, today) < 0) throw refuse('invalid_input', 'follow_up_required', ['followUpOn']);
    followUpOn = input.followUpOn;
  }
  await waiveTask(ctx, { taskId: item.taskId, reasonClass: input.reasonClass, note });
  await updateItem(ctx, item.id, {
    taskState: 'waived', closedAt: ctx.clock.now(), waiverReasonClass: input.reasonClass, waiverNote: note, waivedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null, followUpOn,
  });
  let added: Id[] = [];
  if (followUpOn) {
    // Counted from the primary Reference Date, so the Task is due on the day given.
    const primary = primaryReference(row.kind);
    const days = LocalDate.daysBetween(row.referenceDates[primary]!, followUpOn);
    added = await addItems(ctx, row, [{
      definition: {
        key: nextKey(`follow_up_${item.key}`, items),
        title: item.title,
        titleKey: item.titleKey,
        owner: FALLBACK_OWNER,
        due: { anchor: primary, rule: { kind: 'relative', amount: Math.abs(days), unit: 'calendar_days', direction: days < 0 ? 'before' : 'after' } },
        evidence: { kind: 'confirmation' },
      },
      phase: item.phase,
      itemClass: item.itemClass,
      origin: 'ad_hoc',
      ownerRole: null,
      aboutItem: item.key,
      followUpOn,
    }], note);
  }
  const after = await updateJourney(ctx, row, {});
  await recordAuditEvent(ctx, {
    action: 'journeys.journey.item_waived',
    subject: auditSubject(row),
    reason: note,
    changes: [
      { table: journeysJourneyItem, id: item.id, fields: [{ column: journeysJourneyItem.waiverReasonClass, to: input.reasonClass }, { column: journeysJourneyItem.taskState, from: 'open', to: 'waived' }] },
      ...addedChanges(added),
    ],
  });
  return changed(after);
});

export interface DateChangeInput {
  readonly journeyId: Id;
  /** The Reference Dates that change, by name. */
  readonly referenceDates: Readonly<Record<string, LocalDate>>;
}

export interface DateChangePreview {
  readonly journeyId: Id;
  readonly before: Readonly<Record<string, LocalDate>>;
  readonly after: Readonly<Record<string, LocalDate>>;
  /** The dates the Journey opened with. */
  readonly original: Readonly<Record<string, LocalDate>>;
  readonly changed: readonly string[];
  /** Statutory first. */
  readonly moves: readonly (ItemMove & { readonly title: string; readonly titleKey: string | null })[];
  readonly version: number;
}

function planDateChange(row: JourneyRow, changes: Readonly<Record<string, LocalDate>>) {
  if (row.state !== 'open' && row.state !== 'proposed') throw refuse('domain_rule_violated', 'journey_not_open');
  const answer = checkDateChange(row.kind, row.referenceDates, changes);
  if ('problem' in answer) throw refuse('invalid_input', `date_change.${answer.problem}`, ['referenceDates', ...(answer.reference ? [answer.reference] : [])]);
  return answer;
}

async function previewOf(ctx: OperationContext, row: JourneyRow, moves: readonly { key: string; from: LocalDate | null; to: LocalDate | null }[], plan: { dates: Record<string, LocalDate>; changed: readonly string[] }): Promise<DateChangePreview> {
  const items = await itemsOf(ctx, row.id);
  const byKey = new Map(items.map(item => [item.key, item]));
  return {
    journeyId: row.id,
    before: row.referenceDates,
    after: plan.dates,
    original: row.originalReferenceDates,
    changed: plan.changed,
    moves: classifyMoves(moves, items.map(item => ({ key: item.key, class: item.itemClass })), journeysToday(ctx)).map(move => ({
      ...move, title: byKey.get(move.key)?.title ?? move.key, titleKey: byKey.get(move.key)?.titleKey ?? null,
    })),
    version: row.version,
  };
}

/** What moving the Reference Dates would do, changing nothing (a dry run). */
export const previewDateChange = defineQuery('journeys.previewDateChange', async (ctx, input: DateChangeInput): Promise<DateChangePreview> => {
  requireManage(ctx);
  const row = await findJourney(ctx, input.journeyId);
  await authorizeAbout(ctx, JOURNEYS_MANAGE, await employmentOf(ctx, row.relationshipId));
  const plan = planDateChange(row, input.referenceDates);
  const result = await previewReschedule(ctx, { listId: row.checklistId, anchors: plan.dates });
  return previewOf(ctx, row, result.moves, plan);
});

/** Moves Reference Dates of a running Journey (for this area's groups, inside their own commands). */
export async function moveDates(ctx: CommandContext, row: JourneyRow, changes: Readonly<Record<string, LocalDate>>, reason: string): Promise<DateChangePreview> {
  const plan = planDateChange(row, changes);
  const result = await reschedule(ctx, { listId: row.checklistId, anchors: plan.dates, dryRun: false, reason });
  const items = await itemsOf(ctx, row.id);
  const moved: Id[] = [];
  for (const move of result.moves) {
    const item = items.find(candidate => candidate.taskId === move.taskId);
    if (!item) continue;
    await updateItem(ctx, item.id, { dueOn: move.to, originalDueOn: item.originalDueOn ?? move.from });
    moved.push(item.id);
  }
  const after = await updateJourney(ctx, row, { referenceDates: plan.dates });
  await recordAuditEvent(ctx, {
    action: 'journeys.journey.dates_changed',
    subject: auditSubject(row),
    reason,
    changes: [
      // One entry for the column: an audit change names each field once, however many dates moved.
      { table: journeysJourney, id: row.id, fields: [{ column: journeysJourney.referenceDates, from: plan.changed.map(name => `${name}=${row.referenceDates[name]}`).join(', '), to: plan.changed.map(name => `${name}=${plan.dates[name]}`).join(', ') }] },
      ...moved.map(id => ({ table: journeysJourneyItem, id, fields: [journeysJourneyItem.dueOn] })),
    ],
  });
  return previewOf(ctx, after, result.moves, plan);
}

export const applyDateChange = defineCommand('journeys.applyDateChange', async (ctx, input: DateChangeInput & { reason: string }): Promise<DateChangePreview> => {
  const row = await lockForManage(ctx, input.journeyId);
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  return moveDates(ctx, row, input.referenceDates, reason);
});

/** Cancels one Task, or finds it already closed by its owner (the event had not reached this group yet). */
async function cancelOrSettle(ctx: CommandContext, item: ItemRow, reason: string): Promise<'cancelled' | 'already_closed'> {
  try {
    await cancelTask(ctx, { taskId: item.taskId, reason });
    return 'cancelled';
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'domain_rule_violated') return 'already_closed';
    throw error;
  }
}

/**
 * Cancels a Journey, for this area's groups inside their own commands: a `proposed` one is simply
 * cancelled; an open one has its open Tasks cancelled, its started Journey Actions asked to reverse
 * and its done manual Tasks sent to HR, and stays `cancelling` while reversal Tasks are open.
 */
export async function cancelRun(ctx: CommandContext, row: JourneyRow, reason: string): Promise<JourneyRow> {
  assertRunning(row);
  const now = ctx.clock.now();
  if (row.state === 'proposed') {
    await cancelChecklist(ctx, { listId: row.checklistId, reason });
    const after = await updateJourney(ctx, row, { state: 'cancelled', cancelledAt: now, cancelReason: reason });
    await recordAuditEvent(ctx, { action: 'journeys.journey.cancelled', subject: auditSubject(row), reason, changes: [{ table: journeysJourney, id: row.id, fields: [{ column: journeysJourney.state, from: 'proposed', to: 'cancelled' }] }] });
    return after;
  }
  const items = await itemsOf(ctx, row.id);
  const plan = reversalPlan(items.map(item => ({ key: item.key, state: item.taskState, origin: item.origin, actionKey: item.actionKey, actionRef: item.actionRef })));
  const byKey = new Map(items.map(item => [item.key, item]));
  const reversals: NewItem[] = [];
  for (const entry of plan.reverse) {
    const item = byKey.get(entry.key)!;
    const action = journeyAction(entry.actionKey);
    const outcome = action ? await action.reverse(ctx, entry.ref, reason) : 'needs_human';
    await updateItem(ctx, item.id, { reversalOutcome: outcome });
    if (needsReversalTask(outcome)) reversals.push(reversalItem(item));
  }
  for (const key of plan.review) {
    const item = byKey.get(key)!;
    await updateItem(ctx, item.id, { reversalOutcome: 'review' });
    reversals.push(reversalItem(item));
  }
  let after: JourneyRow;
  let added: Id[] = [];
  if (reversals.length > 0) {
    // The reversal Tasks first, so that cancelling the last open Task does not close the Checklist.
    added = await addItems(ctx, row, reversals, reason);
    for (const key of plan.cancel) {
      const item = byKey.get(key)!;
      const outcome = await cancelOrSettle(ctx, item, reason);
      await updateItem(ctx, item.id, { taskState: outcome === 'cancelled' ? 'cancelled' : 'done', closedAt: now });
    }
    after = await updateJourney(ctx, row, { state: 'cancelling', cancelReason: reason });
  }
  else {
    await cancelChecklist(ctx, { listId: row.checklistId, reason }).catch((error: unknown) => {
      // Every Task is already closed: the Checklist completed on its own.
      if (!(error instanceof HuvelaError && error.code === 'domain_rule_violated')) throw error;
    });
    for (const key of plan.cancel) await updateItem(ctx, byKey.get(key)!.id, { taskState: 'cancelled', closedAt: now });
    after = await updateJourney(ctx, row, { state: 'cancelled', cancelledAt: now, cancelReason: reason });
    await publish(ctx, journeyCancelled, { subject: { kind: journeyKind, id: row.id }, legalEntityId: row.legalEntityId, data: eventData(after) });
  }
  await recordAuditEvent(ctx, {
    action: 'journeys.journey.cancelled',
    subject: auditSubject(row),
    reason,
    changes: [
      { table: journeysJourney, id: row.id, fields: [{ column: journeysJourney.state, from: row.state, to: after.state }] },
      ...items.map(item => ({ table: journeysJourneyItem, id: item.id, fields: [journeysJourneyItem.taskState, journeysJourneyItem.reversalOutcome] })),
      ...addedChanges(added),
    ],
  });
  return after;
}

/** A reversal Task for HR about one item: undo what needs a person, or review a done manual Task. */
function reversalItem(item: ItemRow): NewItem {
  return {
    definition: {
      key: `reversal_${item.key}`,
      title: item.title,
      titleKey: item.titleKey,
      owner: FALLBACK_OWNER,
      evidence: { kind: 'confirmation' },
    },
    phase: item.phase,
    itemClass: item.itemClass,
    origin: 'reversal',
    ownerRole: null,
    aboutItem: item.key,
  };
}

export const cancelJourney = defineCommand('journeys.cancelJourney', async (ctx, input: { journeyId: Id; reason: string }): Promise<JourneyChanged> => {
  const row = await lockForManage(ctx, input.journeyId);
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  return changed(await cancelRun(ctx, row, reason));
});
