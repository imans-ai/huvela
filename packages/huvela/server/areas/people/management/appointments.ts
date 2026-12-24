/**
 * Unit Heads and Acting Managers (ADR 0016 items 4 to 6): dated appointments that HR records, each
 * shown with its access diff before it is applied.
 *
 * - `appointHead(ctx, { unitId, relationshipId, from, until? })`: the head of a unit from a date.
 * - `appointActing(ctx, { unitId | coveredRelationshipId, relationshipId, from, until })`: cover for a
 *   headship or for a named manager over a period; the pack reviews it (Brazil: substitution pay).
 * - `endAppointment(ctx, { appointmentId, lastDay, reason? })`: ends it on a last day; one ended
 *   before its first day is cancelled. Send the appointment's version.
 * - `previewAppointment(ctx, proposal)`: the same checks and the access diff, without writing.
 *
 * Every command takes the organisation-design lock of `org` first, so two edits that together would
 * form a cycle cannot both pass; the cycle check covers every date of the interval the change
 * touches, across reporting lines, headships and acting appointments. The appointed relationship
 * must be in force with traits that allow managing, and is never the appointing actor's own: a
 * self-appointment is refused, and the access module refuses any write about oneself.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { lockOrganisationDesign, resolveStructure } from '../../org';
import { displayNames } from '../identity/persons/names';
import { authorizeAboutRelationship, relationshipPopulation } from '../relationships/core/access';
import { status, traits } from '../relationships/core/reads';
import { type RelationshipRow, findRelationship } from '../relationships/core/rows';
import { peopleRelationship } from '../relationships/core/schema';
import { relationshipPortFor } from '../relationships/core/serving';
import { afterManagementChange } from './changes';
import {
  type GraphAppointment, type ManagerSource, type Resolution, appointmentInForce, diffResolutions, firstCycle, resolveAll,
} from './domain/graph';
import { notFound, refuse } from './errors';
import { appointmentKind } from './kinds';
import { type GraphOverlay, graphReader, loadSource, recordedAppointments, sweep } from './loading';
import { notifyActingStarted } from './notices';
import { type AppointmentReview, peopleManagementAppointment } from './schema';
import { stopWatchingActingEnd, watchActingEnd } from './work';

type AppointmentRow = typeof peopleManagementAppointment.$inferSelect;

export interface AppointHeadInput {
  readonly unitId: Id;
  readonly relationshipId: Id;
  readonly from: LocalDate;
  /** The last day; open-ended when omitted. */
  readonly until?: LocalDate | null;
}

export interface AppointActingInput {
  /** The headship covered; or `coveredRelationshipId`, never both. */
  readonly unitId?: Id | null;
  /** The named manager covered. */
  readonly coveredRelationshipId?: Id | null;
  readonly relationshipId: Id;
  readonly from: LocalDate;
  /** The last day: an acting appointment always has one. */
  readonly until: LocalDate;
}

export interface EndAppointmentInput {
  readonly appointmentId: Id;
  /** The last day it holds; before its first day, it is cancelled. */
  readonly lastDay: LocalDate;
  readonly reason?: string | null;
}

export type AppointmentProposal
  = | ({ readonly action: 'head' } & AppointHeadInput)
    | ({ readonly action: 'acting' } & AppointActingInput)
    | ({ readonly action: 'end' } & EndAppointmentInput);

export interface AppointmentView {
  readonly id: Id;
  readonly role: 'head' | 'acting';
  readonly unitId: Id | null;
  readonly coveredRelationshipId: Id | null;
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly until: LocalDate | null;
  readonly cancelled: boolean;
  readonly endReason: string | null;
  readonly review: AppointmentReview | null;
  readonly version: number;
}

/** A manager as the diff names them. */
export interface DiffManager {
  readonly relationshipId: Id;
  readonly personId: Id | null;
  readonly name: string | null;
  readonly source: ManagerSource;
}

export interface DiffEntry {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  /** `null`: nobody manages the relationship before (or after). */
  readonly before: DiffManager | null;
  readonly after: DiffManager | null;
}

/** Who gains and loses which manager on the change's date (ADR 0016, "Consequences"). */
export interface AccessDiff {
  readonly on: LocalDate;
  readonly changes: readonly DiffEntry[];
  /** Changes about relationships outside the viewer's population: counted, never named. */
  readonly hidden: number;
}

export interface AppointmentResult {
  readonly appointment: AppointmentView;
  readonly diff: AccessDiff;
  /** Warnings of the pack's review of an acting appointment. */
  readonly review: AppointmentReview | null;
}

export interface AppointmentPreview {
  readonly diff: AccessDiff;
  readonly review: AppointmentReview | null;
}

const view = (row: AppointmentRow): AppointmentView => ({
  id: row.id,
  role: row.role,
  unitId: row.unitId,
  coveredRelationshipId: row.coveredRelationshipId,
  relationshipId: row.relationshipId,
  from: row.fromDate,
  until: row.untilDate,
  cancelled: row.cancelledAt !== null,
  endReason: row.endReason,
  review: row.review,
  version: row.version,
});

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** Whether two inclusive periods share a day (`null` until: open-ended). */
function overlaps(a: { from: LocalDate; until: LocalDate | null }, b: { from: LocalDate; until: LocalDate | null }): boolean {
  const aEndsBefore = a.until !== null && LocalDate.compare(a.until, b.from) < 0;
  const bEndsBefore = b.until !== null && LocalDate.compare(b.until, a.from) < 0;
  return !aEndsBefore && !bEndsBefore;
}

async function findAppointment(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<AppointmentRow> {
  const query = ctx.tx.select().from(peopleManagementAppointment)
    .where(and(eq(peopleManagementAppointment.organizationId, ctx.organization.id), eq(peopleManagementAppointment.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('management_appointment');
  return row;
}

async function checkUnitOpen(ctx: OperationContext, unitId: Id, from: LocalDate, until: LocalDate | null): Promise<void> {
  const opened = (await resolveStructure(ctx, { on: from, unitIds: [unitId] })).units[unitId];
  if (!opened || opened.standing === 'missing') throw notFound('org_unit');
  if (opened.standing !== 'valid') throw refuse('domain_rule_violated', 'unit_not_open', ['unitId'], { on: from });
  if (until !== null) {
    const closing = (await resolveStructure(ctx, { on: until, unitIds: [unitId] })).units[unitId];
    if (!closing || closing.standing !== 'valid') throw refuse('domain_rule_violated', 'unit_closes_before_until', ['until'], { on: until });
  }
}

/**
 * The appointed relationship: authorized as a write about it, never the actor's own, in force on
 * the first day (and to the last, when there is one), with traits that allow managing.
 */
async function checkAppointee(ctx: OperationContext, relationshipId: Id, from: LocalDate, until: LocalDate | null): Promise<RelationshipRow> {
  const row = await findRelationship(ctx, relationshipId);
  if (row.personId === await linkedPersonOf(ctx)) throw refuse('domain_rule_violated', 'self_appointment', ['relationshipId']);
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: row, classes: ['employment'] });
  if (row.recordState !== 'confirmed' || (await status(ctx, { relationshipId, date: from })).state !== 'active') {
    throw refuse('domain_rule_violated', 'appointee_not_in_force', ['relationshipId'], { on: from });
  }
  if (until !== null && row.endDate !== null && LocalDate.compare(row.endDate, until) < 0) {
    throw refuse('domain_rule_violated', 'appointment_outlasts_relationship', ['until'], { end: row.endDate });
  }
  if (!(await traits(ctx, { relationshipId, date: from })).mayManage) throw refuse('domain_rule_violated', 'may_not_manage', ['relationshipId']);
  return row;
}

function checkPeriod(from: LocalDate, until: LocalDate | null): void {
  if (until !== null && LocalDate.compare(until, from) < 0) throw refuse('invalid_input', 'until_before_from', ['until']);
}

/** The pack's review of an acting appointment, through the relationship port; an error refuses it. */
async function reviewActing(ctx: OperationContext, appointee: RelationshipRow, from: LocalDate, until: LocalDate): Promise<AppointmentReview> {
  const entity = await getLegalEntity(ctx, { id: appointee.legalEntityId });
  const serving = relationshipPortFor(entity.country, from);
  const traitsOf = await traits(ctx, { relationshipId: appointee.id, date: from });
  const review = serving.port.reviewMovement(
    { proposal: 'acting_appointment', kind: traitsOf.kind, category: traitsOf.category, from, to: until },
    { legalEntityId: appointee.legalEntityId, country: entity.country, relationshipId: appointee.id, personId: appointee.personId },
    from,
  );
  const [error] = review.errors;
  if (error) throw refuse('domain_rule_violated', 'pack_refused', ['relationshipId'], { finding: error.labelKey });
  return { warnings: review.warnings, statutory: review.statutory };
}

/** What a proposal would change, checked: the overlay, the dates it touches and the records it is about. */
interface Plan {
  readonly overlay: GraphOverlay;
  /** The first day the change alters. */
  readonly effective: LocalDate;
  /** The interval the cycle check covers: `[from, to)`. */
  readonly interval: { readonly from: LocalDate; readonly to: LocalDate | null };
  readonly appointment: GraphAppointment;
  readonly appointee: RelationshipRow;
  readonly existing: AppointmentRow | null;
  readonly review: AppointmentReview | null;
  readonly cancels: boolean;
}

const after = (until: LocalDate | null) => (until === null ? null : LocalDate.addDays(until, 1));

async function planHead(ctx: OperationContext, input: AppointHeadInput): Promise<Plan> {
  const from = LocalDate.parse(input.from);
  const until = input.until ? LocalDate.parse(input.until) : null;
  checkPeriod(from, until);
  await checkUnitOpen(ctx, input.unitId, from, until);
  const appointee = await checkAppointee(ctx, input.relationshipId, from, until);
  const taken = (await recordedAppointments(ctx)).find(item => item.role === 'head' && item.unitId === input.unitId && overlaps(item, { from, until }));
  if (taken) throw refuse('domain_rule_violated', 'headship_taken', ['from'], { from: taken.from, until: taken.until ?? '' });
  const appointment: GraphAppointment = { id: newId(), role: 'head', unitId: input.unitId, coveredRelationshipId: null, relationshipId: appointee.id, from, until };
  return { overlay: { appointments: [appointment] }, effective: from, interval: { from, to: after(until) }, appointment, appointee, existing: null, review: null, cancels: false };
}

async function planActing(ctx: OperationContext, input: AppointActingInput): Promise<Plan> {
  const unitId = input.unitId ?? null;
  const coveredId = input.coveredRelationshipId ?? null;
  if ((unitId === null) === (coveredId === null)) throw refuse('invalid_input', 'target_required', ['target']);
  if (!input.until) throw refuse('invalid_input', 'until_required', ['until']);
  const from = LocalDate.parse(input.from);
  const until = LocalDate.parse(input.until);
  checkPeriod(from, until);
  if (unitId) await checkUnitOpen(ctx, unitId, from, until);
  if (coveredId) {
    if (coveredId === input.relationshipId) throw refuse('domain_rule_violated', 'cover_self', ['coveredRelationshipId']);
    const covered = await findRelationship(ctx, coveredId);
    if (covered.recordState !== 'confirmed' || (await status(ctx, { relationshipId: coveredId, date: from })).state !== 'active') {
      throw refuse('domain_rule_violated', 'covered_not_in_force', ['coveredRelationshipId'], { on: from });
    }
  }
  const appointee = await checkAppointee(ctx, input.relationshipId, from, until);
  const taken = (await recordedAppointments(ctx)).find(item => item.role === 'acting'
    && item.unitId === unitId
    && item.coveredRelationshipId === coveredId
    && overlaps(item, { from, until }));
  if (taken) throw refuse('domain_rule_violated', 'cover_taken', ['from'], { from: taken.from, until: taken.until ?? '' });
  const review = await reviewActing(ctx, appointee, from, until);
  const appointment: GraphAppointment = { id: newId(), role: 'acting', unitId, coveredRelationshipId: coveredId, relationshipId: appointee.id, from, until };
  return { overlay: { appointments: [appointment] }, effective: from, interval: { from, to: after(until) }, appointment, appointee, existing: null, review, cancels: false };
}

async function planEnd(ctx: OperationContext, input: EndAppointmentInput, options: { lock?: boolean } = {}): Promise<Plan> {
  const row = await findAppointment(ctx, input.appointmentId, options);
  if (row.cancelledAt !== null) throw refuse('domain_rule_violated', 'already_cancelled');
  const lastDay = LocalDate.parse(input.lastDay);
  if (row.untilDate !== null && LocalDate.compare(lastDay, row.untilDate) >= 0) throw refuse('domain_rule_violated', 'already_ends', ['lastDay'], { until: row.untilDate });
  const appointee = await findRelationship(ctx, row.relationshipId);
  if (appointee.personId === await linkedPersonOf(ctx)) throw refuse('domain_rule_violated', 'self_appointment', ['appointmentId']);
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: appointee, classes: ['employment'] });
  const cancels = LocalDate.compare(lastDay, row.fromDate) < 0;
  const appointment: GraphAppointment = {
    id: row.id, role: row.role, unitId: row.unitId, coveredRelationshipId: row.coveredRelationshipId, relationshipId: row.relationshipId, from: row.fromDate, until: lastDay,
  };
  const overlay: GraphOverlay = cancels ? { withoutAppointmentIds: [row.id] } : { appointments: [appointment] };
  const effective = cancels ? row.fromDate : LocalDate.addDays(lastDay, 1);
  return { overlay, effective, interval: { from: effective, to: after(row.untilDate) }, appointment, appointee, existing: row, review: row.review, cancels };
}

function planOf(ctx: OperationContext, proposal: AppointmentProposal, options: { lock?: boolean } = {}): Promise<Plan> {
  if (proposal.action === 'head') return planHead(ctx, proposal);
  if (proposal.action === 'acting') return planActing(ctx, proposal);
  return planEnd(ctx, proposal, options);
}

/** Refuses the change when, on any date of its interval, a chain of managers would return to its start. */
async function checkCycles(ctx: OperationContext, plan: Plan): Promise<void> {
  const cycle = firstCycle(await sweep(graphReader(ctx, await loadSource(ctx, plan.overlay)), plan.interval.from, plan.interval.to));
  if (cycle) throw refuse('domain_rule_violated', 'cycle', null, { on: cycle.on });
}

/** The access diff on the change's date, named for the viewer's population and counted beyond it. */
async function accessDiff(ctx: OperationContext, plan: Plan): Promise<AccessDiff> {
  const on = plan.effective;
  // One after the other: both read through the command's single transaction.
  const before = await graphReader(ctx, await loadSource(ctx)).at(on);
  const afterChange = await graphReader(ctx, await loadSource(ctx, plan.overlay)).at(on);
  const changes = diffResolutions(resolveAll(before.graph), resolveAll(afterChange.graph));
  if (changes.length === 0) return { on, changes: [], hidden: 0 };
  const ids = [...new Set(changes.flatMap(change => [change.relationshipId, change.before.relationshipId, change.after.relationshipId].filter((id): id is Id => id !== null)))];
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, ids)));
  const personOf = new Map(rows.map(row => [row.id, row.personId]));
  const visible = new Set<Id>();
  if (ctx.can('huvela.people.view')) {
    const reached = await relationshipPopulation(ctx, 'huvela.people.view');
    const seen = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, changes.map(change => change.relationshipId)), reached));
    for (const row of seen) visible.add(row.id);
  }
  const names = await displayNames(ctx, { personIds: [...personOf.values()], purpose: 'everyday' });
  const managerOf = (resolution: Resolution): DiffManager | null => {
    if (!resolution.relationshipId) return null;
    const personId = personOf.get(resolution.relationshipId) ?? null;
    return { relationshipId: resolution.relationshipId, personId, name: personId ? names.get(personId) ?? null : null, source: resolution.source };
  };
  const shown = changes.filter(change => visible.has(change.relationshipId));
  return {
    on,
    changes: shown.map((change) => {
      const personId = personOf.get(change.relationshipId)!;
      return { relationshipId: change.relationshipId, personId, name: names.get(personId) ?? null, before: managerOf(change.before), after: managerOf(change.after) };
    }),
    hidden: changes.length - shown.length,
  };
}

/**
 * What an appointment, or ending one, would change, checked as the command would check it (the
 * cycle check included) but without writing: the access diff on its date and the pack's review.
 */
export const previewAppointment = defineQuery('people.previewAppointment', async (ctx, input: AppointmentProposal): Promise<AppointmentPreview> => {
  const plan = await planOf(ctx, input);
  await checkCycles(ctx, plan);
  return { diff: await accessDiff(ctx, plan), review: plan.review };
});

const unitIdsOf = (appointment: GraphAppointment) => (appointment.unitId ? [appointment.unitId] : []);

async function recordNew(ctx: CommandContext, plan: Plan): Promise<AppointmentResult> {
  await checkCycles(ctx, plan);
  const diff = await accessDiff(ctx, plan);
  const { appointment, appointee } = plan;
  const [row] = await ctx.tx.insert(peopleManagementAppointment).values({
    id: appointment.id,
    organizationId: ctx.organization.id,
    role: appointment.role,
    unitId: appointment.unitId,
    coveredRelationshipId: appointment.coveredRelationshipId,
    relationshipId: appointment.relationshipId,
    fromDate: appointment.from,
    untilDate: appointment.until,
    review: plan.review,
    appointedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: appointment.role === 'head' ? 'people.unit_head.appointed' : 'people.acting_manager.appointed',
    subject: { kind: appointmentKind, id: appointment.id, personId: appointee.personId, legalEntityId: appointee.legalEntityId, employmentRelationshipId: appointee.id },
    changes: [{
      table: peopleManagementAppointment,
      id: appointment.id,
      fields: [peopleManagementAppointment.role, peopleManagementAppointment.unitId, peopleManagementAppointment.coveredRelationshipId, peopleManagementAppointment.relationshipId, peopleManagementAppointment.fromDate, peopleManagementAppointment.untilDate],
    }],
  });
  await afterManagementChange(ctx, { from: plan.effective, subject: { kind: appointmentKind, id: appointment.id }, unitIds: unitIdsOf(appointment) });
  if (appointment.role === 'acting' && appointment.until !== null) {
    await notifyActingStarted(ctx, { appointmentId: appointment.id, personId: appointee.personId, from: appointment.from, until: appointment.until });
    await watchActingEnd(ctx, { appointmentId: appointment.id, until: appointment.until });
  }
  return { appointment: view(row!), diff, review: plan.review };
}

/** Appoints the head of a unit from a date (open-ended unless `until` is given). Returns the access diff it applied. */
export const appointHead = defineCommand('people.appointHead', async (ctx, input: AppointHeadInput): Promise<AppointmentResult> => {
  await lockOrganisationDesign(ctx);
  return recordNew(ctx, await planHead(ctx, input));
});

/** Appoints an Acting Manager over a headship or a named manager for a period. Returns the access diff and the pack's warnings. */
export const appointActing = defineCommand('people.appointActing', async (ctx, input: AppointActingInput): Promise<AppointmentResult> => {
  await lockOrganisationDesign(ctx);
  return recordNew(ctx, await planActing(ctx, input));
});

/** Ends an appointment on its last day, or cancels it when that is before its first day. Send the appointment's version. */
export const endAppointment = defineCommand('people.endAppointment', async (ctx, input: EndAppointmentInput): Promise<AppointmentResult> => {
  await lockOrganisationDesign(ctx);
  const plan = await planEnd(ctx, input, { lock: true });
  const existing = plan.existing!;
  ctx.expectVersion(existing.version);
  await checkCycles(ctx, plan);
  const diff = await accessDiff(ctx, plan);
  const reason = input.reason?.trim() || null;
  const [row] = await ctx.tx.update(peopleManagementAppointment)
    .set({
      untilDate: plan.appointment.until,
      endReason: reason,
      endedBy: actorOf(ctx),
      ...(plan.cancels ? { cancelledAt: ctx.clock.now() } : {}),
      version: existing.version + 1,
    })
    .where(and(eq(peopleManagementAppointment.organizationId, ctx.organization.id), eq(peopleManagementAppointment.id, existing.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: plan.cancels ? 'people.management_appointment.cancelled' : 'people.management_appointment.ended',
    subject: { kind: appointmentKind, id: existing.id, personId: plan.appointee.personId, legalEntityId: plan.appointee.legalEntityId, employmentRelationshipId: plan.appointee.id },
    ...(reason ? { reason } : {}),
    changes: [{ table: peopleManagementAppointment, id: existing.id, fields: [{ column: peopleManagementAppointment.untilDate, from: existing.untilDate, to: plan.appointment.until }] }],
  });
  await afterManagementChange(ctx, { from: plan.effective, subject: { kind: appointmentKind, id: existing.id }, unitIds: unitIdsOf(plan.appointment) });
  if (existing.role === 'acting') {
    if (plan.cancels) await stopWatchingActingEnd(ctx, existing.id);
    else if (plan.appointment.until !== null) await watchActingEnd(ctx, { appointmentId: existing.id, until: plan.appointment.until });
  }
  return { appointment: view(row!), diff, review: existing.review };
});

/** The appointments of a unit (heads and cover) and those covering some managers, not cancelled, oldest first. */
export async function appointmentsAbout(ctx: OperationContext, input: { unitIds?: readonly Id[]; coveredRelationshipIds?: readonly Id[]; appointeeIds?: readonly Id[] }): Promise<AppointmentView[]> {
  const rows = await ctx.tx.select().from(peopleManagementAppointment)
    .where(eq(peopleManagementAppointment.organizationId, ctx.organization.id));
  const units = new Set(input.unitIds ?? []);
  const covered = new Set(input.coveredRelationshipIds ?? []);
  const appointees = new Set(input.appointeeIds ?? []);
  return rows
    .filter(row => row.cancelledAt === null)
    .filter(row => (row.unitId !== null && units.has(row.unitId))
      || (row.coveredRelationshipId !== null && covered.has(row.coveredRelationshipId))
      || appointees.has(row.relationshipId))
    .sort((a, b) => LocalDate.compare(a.fromDate, b.fromDate))
    .map(view);
}

/** Whether an appointment holds on a date. */
export const appointmentHolds = (appointment: AppointmentView, on: LocalDate): boolean =>
  !appointment.cancelled && appointmentInForce({ from: appointment.from, until: appointment.until }, on);

export interface TrustedAppointment {
  readonly id: Id;
  readonly role: 'head' | 'acting';
  readonly unitId: Id | null;
  readonly coveredRelationshipId: Id | null;
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly until: LocalDate | null;
}

/**
 * For the demo (an import later): records an appointment whose recording the caller authorized,
 * with its audit event, the pack's review of an acting one and its due work, but without the access
 * check, the cycle check or the rebuild: the caller rebuilds the projection once at the end
 * (`afterManagementChange`). Not exported from the area's entry point.
 */
export async function insertAppointment(ctx: CommandContext, input: TrustedAppointment): Promise<void> {
  const appointee = await findRelationship(ctx, input.relationshipId);
  const review = input.role === 'acting' && input.until !== null ? await reviewActing(ctx, appointee, input.from, input.until) : null;
  await ctx.tx.insert(peopleManagementAppointment).values({
    id: input.id,
    organizationId: ctx.organization.id,
    role: input.role,
    unitId: input.unitId,
    coveredRelationshipId: input.coveredRelationshipId,
    relationshipId: input.relationshipId,
    fromDate: input.from,
    untilDate: input.until,
    review,
    appointedBy: actorOf(ctx),
  });
  await recordAuditEvent(ctx, {
    action: input.role === 'head' ? 'people.unit_head.appointed' : 'people.acting_manager.appointed',
    subject: { kind: appointmentKind, id: input.id, personId: appointee.personId, legalEntityId: appointee.legalEntityId, employmentRelationshipId: appointee.id },
  });
  if (input.role === 'acting' && input.until !== null) await watchActingEnd(ctx, { appointmentId: input.id, until: input.until });
}
