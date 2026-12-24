/**
 * Collective Absences: a shutdown decided for a Legal Entity, some Establishments or some units by
 * holders of `huvela.time_off.program` (the routes check the Host Permission; a Collective Absence
 * is Organization data until it is applied).
 *
 * - `draftCollectiveAbsence` creates a draft, or changes a draft or a rejected one (`If-Match`).
 * - `submitCollectiveAbsence` (`If-Match`) runs the pack's review; an `error` stops it; the Approval
 *   Case of `time-off.collective_absence` opens (holders of the HR generalist profile, else the
 *   administrator; never the preparer, and the sole-authority exception never applies).
 * - `applyCollectiveAbsence` (`If-Match`, approved): the population is frozen at each period's
 *   start; each member is reviewed again and written on their own, all or nothing: excluded members
 *   are listed with the pack's reason, a member outside the actor's Grant of `program` or whose
 *   dates collide is rolled back and listed as failed, and the others get one Absence under the
 *   type and, for the days beyond what they hold, one under the pack's paid-leave type. A member
 *   with proportional days has the acquisition period in course closed by the regime replay. The
 *   ledger follows each Absence; the Formalities of the whole open; members are notified, never
 *   asked to accept. Applying again before the start writes only the members not yet listed.
 * - `cancelCollectiveAbsence` (`If-Match`, a reason): before an applied one starts, its Absences are
 *   cancelled and the days return; a pending one's case is cancelled; open Formalities become not
 *   applicable.
 *
 * On a pack without `time-off.collective` (the `generic` pack) it is a plain shutdown: members away
 * are excluded, the others take the type, nothing is split.
 */
import { and, eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { getUnit } from '../../../org';
import { authorize } from '../../../../kernel/access';
import { type Resolution, cancelCase, defineRequestType, openCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { emit } from '../../../../kernel/notifications';
import { publish } from '../../../../kernel/outbox';
import { getEstablishment, getLegalEntity } from '../../../../kernel/structure';
import { LocalDate, today } from '../../../../kernel/time';
import { type AreaRecordInput, cancelForArea, recordAllForArea } from '../../absences/system-writes';
import { followAbsence } from '../../entitlements/adjustments/follow';
import { syncCollectiveFormalities } from '../../formalities/collective';
import { resolveAbsenceType } from '../../types';
import { actorId } from '../kinds';
import { reconcileRegimes } from '../links';
import { periodProblem, returnOnOf, splitDays } from './domain/split';
import { refuse } from './errors';
import { collectiveApplied, collectiveCancelled } from './events';
import { collectiveAbsenceKind, collectivePage } from './kinds';
import { collectiveAppliedType } from './notices';
import type { CollectivePeriod } from './ports';
import { type ReviewedMember, loadCollective, reviewCollective, whereCollective } from './review';
import { type CollectiveRow, type CollectiveScope, type CollectiveState, timeOffCollectiveAbsence, timeOffCollectiveMember, timeOffCollectivePeriod } from './schema';

export const PROGRAM: PermissionCode = 'huvela.time_off.program';
export const COLLECTIVE_ABSENCE_TYPE = 'time-off.collective_absence';

const C = timeOffCollectiveAbsence;
const P = timeOffCollectivePeriod;
const M = timeOffCollectiveMember;

/** The categories a shutdown may be recorded under: vacation, a compensatory day, unpaid or paid leave of another kind. */
const COLLECTIVE_CATEGORIES: readonly string[] = ['vacation', 'compensatory', 'unpaid', 'other'];

const subjectOf = (row: CollectiveRow) => ({ kind: collectiveAbsenceKind, id: row.id, legalEntityId: row.legalEntityId });

export interface CollectiveInput {
  /** Absent: a new draft. */
  readonly id?: Id | null;
  readonly legalEntityId: Id;
  readonly scopeKind: CollectiveScope;
  /** The Establishments or units; left out for the whole Legal Entity. */
  readonly scopeIds?: readonly Id[];
  readonly name: string;
  readonly typeCode: string;
  readonly periods: readonly CollectivePeriod[];
  readonly note?: string | null;
}

export interface CollectiveResult {
  readonly id: Id;
  readonly state: CollectiveState;
  readonly version: number;
}

export interface ApplyResult extends CollectiveResult {
  readonly included: number;
  readonly excluded: number;
  readonly failed: number;
}

const resultOf = (row: CollectiveRow): CollectiveResult => ({ id: row.id, state: row.state, version: row.version });

// ---------------------------------------------------------------------------------------------
// Drafting

function checkedPeriods(input: CollectiveInput): CollectivePeriod[] {
  if (input.periods.length === 0) throw refuse('invalid_input', 'periods_required', ['periods']);
  if (input.periods.length > 3) throw refuse('invalid_input', 'too_many_periods', ['periods']);
  const periods = input.periods
    .map(period => ({ startsOn: LocalDate.parse(period.startsOn), endsOn: LocalDate.parse(period.endsOn) }))
    .sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn));
  const problem = periodProblem(periods);
  if (problem) throw refuse('invalid_input', problem.rule, ['periods', String(problem.index)]);
  return periods;
}

/** The scope's ids, each checked to belong to the Legal Entity (an Establishment) or to exist on the first day (a unit). */
async function checkedScope(ctx: OperationContext, input: CollectiveInput, first: LocalDate): Promise<Id[]> {
  if (input.scopeKind === 'legal_entity') return [];
  const ids = [...new Set(input.scopeIds ?? [])];
  if (ids.length === 0) throw refuse('invalid_input', 'scope_required', ['scopeIds']);
  for (const id of ids) {
    if (input.scopeKind === 'establishments') {
      const place = await getEstablishment(ctx, { id }).catch(() => null);
      if (!place || place.legalEntityId !== input.legalEntityId) throw refuse('invalid_input', 'scope_outside_entity', ['scopeIds']);
    }
    else {
      const unit = await getUnit(ctx, { id, on: first }).catch(() => null);
      if (!unit?.node) throw refuse('invalid_input', 'scope_unknown', ['scopeIds']);
    }
  }
  return ids;
}

async function writePeriods(ctx: CommandContext, id: Id, periods: readonly CollectivePeriod[]) {
  const removed = await ctx.tx.delete(P).where(and(eq(P.organizationId, ctx.organization.id), eq(P.collectiveAbsenceId, id))).returning({ id: P.id });
  const added = await ctx.tx.insert(P).values(periods.map((period, index) => ({ organizationId: ctx.organization.id, collectiveAbsenceId: id, sequence: index + 1, startsOn: period.startsOn, endsOn: period.endsOn }))).returning({ id: P.id });
  return [...removed, ...added].map(row => ({ table: P, id: row.id, fields: [P.sequence, P.startsOn, P.endsOn] }));
}

/** Creates a draft, or changes a draft or a rejected one (`If-Match`). */
export const draftCollectiveAbsence = defineCommand('time-off.draftCollectiveAbsence', async (ctx, input: CollectiveInput): Promise<CollectiveResult> => {
  const name = input.name.trim();
  if (!name) throw refuse('invalid_input', 'name_required', ['name']);
  const periods = checkedPeriods(input);
  const first = periods[0]!.startsOn;
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const type = await resolveAbsenceType(ctx, { code: input.typeCode, legalEntityId: entity.id, on: first }).catch((error: unknown) => {
    if (error instanceof HuvelaError && (error.code === 'not_found' || error.code === 'invalid_input')) throw refuse('invalid_input', 'type_unknown', ['typeCode']);
    throw error;
  });
  if (!type.active) throw refuse('invalid_input', 'type_inactive', ['typeCode']);
  if (type.attributes.protected || !COLLECTIVE_CATEGORIES.includes(type.attributes.category) || type.attributes.unit === 'hours') throw refuse('invalid_input', 'type_not_collective', ['typeCode']);
  const values = {
    legalEntityId: entity.id,
    scopeKind: input.scopeKind,
    scopeIds: await checkedScope(ctx, input, first),
    name,
    typeCode: type.code,
    note: input.note?.trim() || null,
  };
  let row: CollectiveRow | undefined;
  if (input.id) {
    const { row: existing } = await loadCollective(ctx, input.id, { lock: true });
    ctx.expectVersion(existing.version);
    if (existing.state !== 'draft' && existing.state !== 'rejected') throw refuse('domain_rule_violated', 'not_editable');
    [row] = await ctx.tx.update(C).set({ ...values, state: 'draft', version: existing.version + 1 }).where(whereCollective(ctx, existing.id)).returning();
  }
  else {
    [row] = await ctx.tx.insert(C).values({ ...values, organizationId: ctx.organization.id, state: 'draft', preparedBy: actorId(ctx) }).returning();
  }
  if (!row) throw new Error('time-off: the Collective Absence was not written');
  const periodChanges = await writePeriods(ctx, row.id, periods);
  await recordAuditEvent(ctx, {
    action: input.id ? 'time-off.collective.changed' : 'time-off.collective.drafted',
    subject: subjectOf(row),
    changes: [{ table: C, id: row.id, fields: [C.name, C.typeCode, C.scopeKind, C.scopeIds, C.state] }, ...periodChanges],
  });
  return resultOf(row);
});

// ---------------------------------------------------------------------------------------------
// Approval

const daysOf = (periods: readonly CollectivePeriod[]) => periods.reduce((sum, period) => sum + LocalDate.daysBetween(period.startsOn, period.endsOn) + 1, 0);

/** Sends a draft or a rejected one for approval after the pack's review; an `error` stops it (`If-Match`). */
export const submitCollectiveAbsence = defineCommand('time-off.submitCollectiveAbsence', async (ctx, input: { id: Id }): Promise<CollectiveResult> => {
  const { row, periods } = await loadCollective(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state !== 'draft' && row.state !== 'rejected') throw refuse('domain_rule_violated', 'not_submittable');
  const reviewed = await reviewCollective(ctx, row, periods);
  if (reviewed.status === 'stale_dataset') throw refuse('domain_rule_violated', 'stale_dataset', null, { key: reviewed.key, coverageUntil: reviewed.coverageUntil });
  const errors = reviewed.issues.filter(issue => issue.level === 'error');
  if (errors.length > 0) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.time_off_collective.errors.review_errors',
      params: { count: errors.length },
      message: 'time-off collective: review_errors',
      details: { rule: 'review_errors', checks: errors },
    });
  }
  const type = await resolveAbsenceType(ctx, { code: row.typeCode, legalEntityId: row.legalEntityId, on: periods[0]!.startsOn });
  const revision = row.revision + 1;
  const opened = await openCase(ctx, {
    requestType: COLLECTIVE_ABSENCE_TYPE,
    subject: { kind: collectiveAbsenceKind, id: row.id, personId: null, relationshipId: null, legalEntityId: row.legalEntityId },
    revision: String(revision),
    facts: {
      legal_entity: row.legalEntityId,
      category: type.attributes.category,
      type: type.code,
      members: reviewed.members.filter(member => member.outcome === 'include').length,
      days: daysOf(periods),
      periods: periods.length,
    },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_approver');
  const [updated] = await ctx.tx.update(C)
    .set({ state: 'pending', revision, approvalCaseId: opened.caseId, review: reviewed.stored, version: row.version + 1 })
    .where(whereCollective(ctx, row.id))
    .returning();
  await recordAuditEvent(ctx, { action: 'time-off.collective.submitted', subject: subjectOf(row), changes: [{ table: C, id: row.id, fields: [C.state, C.revision, C.review] }] });
  return resultOf(updated!);
});
/** The case's effect, in the deciding transaction: approved, rejected (editable again) or back to draft. */
async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const { row } = await loadCollective(ctx, resolution.subject.id, { lock: true });
  if (row.state !== 'pending' || String(row.revision) !== resolution.revision) return;
  const next: CollectiveState = resolution.state === 'approved' ? 'approved' : resolution.state === 'rejected' ? 'rejected' : 'draft';
  await ctx.tx.update(C).set({ state: next, version: row.version + 1 }).where(whereCollective(ctx, row.id));
  await recordAuditEvent(ctx, { action: `time-off.collective.${next === 'draft' ? 'returned' : next}`, subject: subjectOf(row), changes: [{ table: C, id: row.id, fields: [{ column: C.state, from: row.state, to: next }] }] });
}

/**
 * The Request Type of a Collective Absence: holders of the HR generalist profile in scope, else the
 * administrator; an Organization names its own approver by publishing a variant of the route. The
 * preparer never decides (the kernel keeps the requester out, and the sole-authority exception is
 * off). Its facts never name a person.
 */
export const collectiveAbsenceRequestType = defineRequestType({
  key: COLLECTIVE_ABSENCE_TYPE,
  labelKey: 'huvela.time_off_collective.request_type',
  subjectKind: 'time_off_collective_absence',
  facts: {
    legal_entity: 'legal_entity',
    category: 'code',
    type: 'code',
    members: 'number',
    days: 'number',
    periods: 'number',
  },
  defaultRoute: {
    stages: [{
      key: 'hr',
      label: 'huvela.time_off_collective.stage',
      approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }],
      quorum: { kind: 'any' },
      due: { amount: 3, unit: 'business_days' },
      reminders: [2],
    }],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  },
  soleAuthority: false,
  link: subject => collectivePage(subject.id),
  onResolved,
});

// ---------------------------------------------------------------------------------------------
// Applying

/** Whether the actor's Grant of `program` reaches the member. */
async function reaches(ctx: OperationContext, member: ReviewedMember): Promise<boolean> {
  try {
    await authorize(ctx, { capability: PROGRAM, subject: { personId: member.candidate.personId, relationshipId: member.candidate.relationshipId, legalEntityId: member.candidate.legalEntityId }, classes: ['time'] });
    return true;
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission')) return false;
    throw error;
  }
}

interface Written {
  readonly outcome: 'included' | 'excluded' | 'failed';
  readonly reason: string | null;
  readonly absenceIds: readonly Id[];
}

/** Writes one member's Absences, all or none; a refusal is the member's failure, never the whole's. */
async function writeMember(ctx: CommandContext, row: CollectiveRow, member: ReviewedMember, paidLeaveTypeCode: string | null, options: { checkAccess: boolean; today: LocalDate }): Promise<Written> {
  if (member.outcome === 'exclude') return { outcome: 'excluded', reason: member.reason, absenceIds: [] };
  if (options.checkAccess && !(await reaches(ctx, member))) return { outcome: 'failed', reason: 'huvela.time_off_collective.failures.no_access', absenceIds: [] };
  const { candidate } = member;
  const { main, paid } = paidLeaveTypeCode === null ? { main: candidate.periods, paid: [] } : splitDays(candidate.periods, member.paidLeaveDays);
  const returnOn = returnOnOf(candidate.periods);
  const base = { relationshipId: candidate.relationshipId, dayPart: 'full' as const, origin: 'collective' as const, originRef: row.id, state: 'confirmed' as const };
  const inputs: AreaRecordInput[] = [
    ...main.map(stretch => ({ ...base, typeCode: row.typeCode, startsOn: stretch.startsOn, endsOn: stretch.endsOn, packData: { collective: { collectiveAbsenceId: row.id, proportional: member.proportional, returnOn } } })),
    ...(paidLeaveTypeCode === null ? [] : paid.map(stretch => ({ ...base, typeCode: paidLeaveTypeCode, startsOn: stretch.startsOn, endsOn: stretch.endsOn, packData: { collective: { collectiveAbsenceId: row.id } } }))),
  ];
  let written: { id: Id }[];
  try {
    written = await recordAllForArea(ctx, inputs);
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'domain_rule_violated' || error.code === 'invalid_input' || error.code === 'stale_dataset')) {
      return { outcome: 'failed', reason: error.i18nKey, absenceIds: [] };
    }
    throw error;
  }
  // The regime replay closes the period in course of a member with proportional days (art. 140).
  if (member.proportional) await reconcileRegimes(ctx, candidate.relationshipId, options.today);
  for (const absence of written) await followAbsence(ctx, { absenceId: absence.id, reason: 'huvela.time_off_collective.reasons.applied' });
  return { outcome: 'included', reason: null, absenceIds: written.map(absence => absence.id) };
}

/** Applies an approved Collective Absence; `checkAccess: false` only for the demo's part. */
async function applyCollective(ctx: CommandContext, id: Id, options: { checkAccess: boolean; expectVersion: boolean }): Promise<ApplyResult> {
  const { row, periods } = await loadCollective(ctx, id, { lock: true });
  if (options.expectVersion) ctx.expectVersion(row.version);
  if (row.state !== 'approved' && row.state !== 'applied') throw refuse('domain_rule_violated', 'not_approved');
  const first = periods[0];
  const last = periods.at(-1);
  if (!first || !last) throw refuse('domain_rule_violated', 'not_approved');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const on = today(ctx.clock, entity.timeZone);
  if (row.state === 'applied' && LocalDate.compare(first.startsOn, on) <= 0) throw refuse('domain_rule_violated', 'already_started');
  const reviewed = await reviewCollective(ctx, row, periods);
  if (reviewed.status === 'stale_dataset') throw refuse('domain_rule_violated', 'stale_dataset', null, { key: reviewed.key, coverageUntil: reviewed.coverageUntil });
  const listed = new Set((await ctx.tx.select({ relationshipId: M.relationshipId }).from(M)
    .where(and(eq(M.organizationId, ctx.organization.id), eq(M.collectiveAbsenceId, row.id)))).map(member => member.relationshipId));
  const counts = { included: 0, excluded: 0, failed: 0 };
  const memberIds: Id[] = [];
  for (const member of reviewed.members) {
    const { candidate } = member;
    if (listed.has(candidate.relationshipId)) continue;
    const written = await writeMember(ctx, row, member, reviewed.paidLeaveTypeCode, { checkAccess: options.checkAccess, today: on });
    counts[written.outcome] += 1;
    const [inserted] = await ctx.tx.insert(M).values({
      organizationId: ctx.organization.id,
      collectiveAbsenceId: row.id,
      relationshipId: candidate.relationshipId,
      personId: candidate.personId,
      legalEntityId: candidate.legalEntityId,
      outcome: written.outcome,
      reason: written.reason,
      proportional: written.outcome === 'included' && member.proportional,
      entitledDays: member.entitledDays,
      paidLeaveDays: written.outcome === 'included' ? Math.min(member.paidLeaveDays, candidate.days) : 0,
      warnings: [...member.warnings],
      absenceIds: [...written.absenceIds],
      appliedAt: ctx.clock.now(),
    }).returning({ id: M.id });
    if (inserted) memberIds.push(inserted.id);
    if (written.outcome === 'included') {
      const memberLast = candidate.periods.at(-1)?.endsOn ?? last.endsOn;
      await emit(ctx, {
        type: collectiveAppliedType,
        recipients: [{ personId: candidate.personId }],
        subject: { kind: collectiveAbsenceKind, id: row.id, personId: candidate.personId, relationshipId: candidate.relationshipId, legalEntityId: candidate.legalEntityId },
        params: { startsOn: candidate.firstDay, endsOn: memberLast },
        key: `collective-applied:${row.id}:${candidate.relationshipId}`,
      });
    }
  }
  await syncCollectiveFormalities(ctx, { collectiveAbsenceId: row.id, legalEntityId: row.legalEntityId, establishmentId: row.scopeKind === 'establishments' ? row.scopeIds[0] ?? null : null, startsOn: first.startsOn, endsOn: last.endsOn, live: true });
  const [updated] = await ctx.tx.update(C)
    .set({ state: 'applied', appliedAt: row.appliedAt ?? ctx.clock.now(), version: row.version + 1 })
    .where(whereCollective(ctx, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.collective.applied',
    subject: subjectOf(row),
    changes: [{ table: C, id: row.id, fields: [{ column: C.state, from: row.state, to: 'applied' }] }, ...memberIds.map(memberId => ({ table: M, id: memberId, fields: [M.outcome, M.reason, M.absenceIds] }))],
  });
  if (row.state === 'approved') {
    await publish(ctx, collectiveApplied, { subject: { kind: collectiveAbsenceKind, id: row.id }, legalEntityId: row.legalEntityId, data: { collectiveAbsenceId: row.id, legalEntityId: row.legalEntityId, startsOn: first.startsOn, endsOn: last.endsOn } });
  }
  return { ...resultOf(updated!), ...counts };
}

/** Applies an approved Collective Absence (`If-Match`). Applying again before the start writes only the members not yet listed. */
export const applyCollectiveAbsence = defineCommand('time-off.applyCollectiveAbsence', async (ctx, input: { id: Id }): Promise<ApplyResult> =>
  applyCollective(ctx, input.id, { checkAccess: true, expectVersion: true }));

/**
 * The demo's path ("Demo data": the Manaus plant shutdown): the demo loader holds no Grant and
 * decides no case, so this approves a draft as its case would, recorded and audited, and applies it
 * with every rule but the reach check. Never exported from the area.
 */
export async function seedCollectiveAbsence(ctx: CommandContext, input: CollectiveInput): Promise<ApplyResult> {
  const draft = await draftCollectiveAbsence(ctx, input);
  const { row, periods } = await loadCollective(ctx, draft.id, { lock: true });
  const reviewed = await reviewCollective(ctx, row, periods);
  const [approved] = await ctx.tx.update(C)
    .set({ state: 'approved', revision: row.revision + 1, review: reviewed.status === 'reviewed' ? reviewed.stored : null, version: row.version + 1 })
    .where(whereCollective(ctx, row.id))
    .returning();
  await recordAuditEvent(ctx, { action: 'time-off.collective.approved', subject: subjectOf(approved!), reason: 'demo', changes: [{ table: C, id: row.id, fields: [{ column: C.state, from: row.state, to: 'approved' }] }] });
  return applyCollective(ctx, row.id, { checkAccess: false, expectVersion: false });
}

// ---------------------------------------------------------------------------------------------
// Cancelling

/** Cancels a Collective Absence before it starts; an applied one cancels its members' Absences (`If-Match`). */
export const cancelCollectiveAbsence = defineCommand('time-off.cancelCollectiveAbsence', async (ctx, input: { id: Id; reason: string }): Promise<CollectiveResult> => {
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const { row, periods } = await loadCollective(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'already_cancelled');
  const first = periods[0];
  const last = periods.at(-1);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  if (row.state === 'applied' && first && LocalDate.compare(first.startsOn, today(ctx.clock, entity.timeZone)) <= 0) throw refuse('domain_rule_violated', 'already_started');
  if (row.state === 'pending' && row.approvalCaseId) await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'time-off.collective.cancelled' });
  if (row.state === 'applied') {
    const members = await ctx.tx.select().from(M).where(and(eq(M.organizationId, ctx.organization.id), eq(M.collectiveAbsenceId, row.id), eq(M.outcome, 'included')));
    const on = today(ctx.clock, entity.timeZone);
    for (const member of members) {
      for (const absenceId of member.absenceIds) {
        await cancelForArea(ctx, { absenceId, reason });
        await followAbsence(ctx, { absenceId, reason });
      }
      if (member.proportional) await reconcileRegimes(ctx, member.relationshipId, on);
    }
    if (first && last) await syncCollectiveFormalities(ctx, { collectiveAbsenceId: row.id, legalEntityId: row.legalEntityId, establishmentId: null, startsOn: first.startsOn, endsOn: last.endsOn, live: false });
  }
  const [updated] = await ctx.tx.update(C).set({ state: 'cancelled', cancelReason: reason, version: row.version + 1 }).where(whereCollective(ctx, row.id)).returning();
  await recordAuditEvent(ctx, { action: 'time-off.collective.cancelled', subject: subjectOf(row), reason, changes: [{ table: C, id: row.id, fields: [{ column: C.state, from: row.state, to: 'cancelled' }] }] });
  if (row.state === 'applied' && first && last) {
    await publish(ctx, collectiveCancelled, { subject: { kind: collectiveAbsenceKind, id: row.id }, legalEntityId: row.legalEntityId, data: { collectiveAbsenceId: row.id, legalEntityId: row.legalEntityId, startsOn: first.startsOn, endsOn: last.endsOn } });
  }
  return resultOf(updated!);
});
