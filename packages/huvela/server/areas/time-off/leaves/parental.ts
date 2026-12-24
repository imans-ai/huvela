/**
 * Parental leaves: HR records the event and the choices; the pack computes the end and the
 * stretches from its dated datasets (the statutory part and each extension have their own payers),
 * and the protection facts follow. No Approval Case.
 *
 * - `previewParentalLeave`: the plan for a set of facts, with the pack's open points, before saving.
 * - `recordParentalLeave`: records the Absence (through the absence core, with its collision and
 *   backdate rules), re-treats it into the pack's stretches, keeps the parental facts, closes the
 *   window of an open pregnancy notice at the birth and proposes the paternity protection.
 * - `recordParentalEvent`: the birth or the discharge after the leave was recorded; the plan is
 *   computed again and the absence changed and re-treated.
 *
 * The Empresa Cidadã enrolment is a dated setting of the Legal Entity in its pack data
 * (`empresa_cidada_since`); the worker's request is a fact of the leave. On a pack without leave
 * rules the command refuses and HR records the leave as an Organization type.
 */
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { capability } from '../../../kernel/country';
import { recordAuditEvent } from '../../../kernel/audit';
import { storeDocument } from '../../../kernel/documents';
import type { UploadedFile } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { employerAttributesPort, getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { changeAbsence, recordAbsence } from '../absences';
import { type LeaveContext, REASONS, leaveContext, retreatAbsence } from './core';
import { notFound, refuse } from './errors';
import { MANAGE, parentalLeaveKind } from './kinds';
import { leavesOf } from './pack';
import type { ParentRole, ParentalEvent, ParentalFacts, ParentalPlan } from './ports';
import { closePregnancyWindows, proposeProtection } from './protection';
import { type ParentalLeaveRow, timeOffParentalLeave } from './schema';

export interface ParentalLeaveInput {
  readonly relationshipId: Id;
  readonly event: ParentalEvent;
  readonly role: ParentRole;
  readonly expectedOn?: LocalDate | null;
  readonly eventOn?: LocalDate | null;
  readonly leaveStart: LocalDate;
  readonly extensionRequested?: boolean;
  readonly hospitalisationFrom?: LocalDate | null;
  readonly dischargedOn?: LocalDate | null;
  readonly note?: string | null;
}

export interface RecordParentalLeaveInput extends ParentalLeaveInput {
  /** The certificate of the event or the court decision. */
  readonly evidence?: UploadedFile | null;
  /** From `previewAbsenceChange` when the leave starts before today. */
  readonly previewToken?: string | null;
  /** When the pack refuses the collision with a running absence, HR records it as an interruption, with a reason. */
  readonly collision?: { readonly resolution: 'interrupt'; readonly reason: string } | null;
}

/**
 * The Empresa Cidadã enrolment of a Legal Entity on a date, from its pack data
 * (`empresa_cidada_since`, a date): `null` while the pack declares no Legal Entity attributes, so
 * the enrolment cannot have been recorded.
 */
function enrolledOn(entity: { readonly country: string; readonly packData: Readonly<Record<string, unknown>> }, on: LocalDate): boolean | null {
  if (capability(entity, employerAttributesPort, on).level === 'unsupported') return null;
  const since = entity.packData.empresa_cidada_since;
  return typeof since === 'string' && LocalDate.is(since) && since <= on;
}

const date = (value: LocalDate | null | undefined): LocalDate | null => (value ? LocalDate.parse(value) : null);

function factsOf(input: ParentalLeaveInput, employerEnrolled: boolean | null): ParentalFacts {
  const from = date(input.hospitalisationFrom);
  return {
    event: input.event,
    role: input.role,
    expectedOn: date(input.expectedOn),
    eventOn: date(input.eventOn),
    leaveStart: LocalDate.parse(input.leaveStart),
    extensionRequested: input.extensionRequested ?? false,
    employerEnrolled,
    hospitalisation: from === null ? null : { from, dischargedOn: date(input.dischargedOn) },
    extraDays: 0,
  };
}

async function planFor(ctx: OperationContext, input: ParentalLeaveInput): Promise<{ plan: ParentalPlan; personId: Id; legalEntityId: Id }> {
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw notFound('time_off_absence');
  const entity = await getLegalEntity(ctx, { id: facts.legalEntityId });
  const leaveStart = LocalDate.parse(input.leaveStart);
  const leaves = leavesOf(entity, leaveStart);
  if (!leaves) throw refuse('domain_rule_violated', 'no_parental_rules');
  const plan = leaves.parentalPlan(factsOf(input, enrolledOn(entity, date(input.eventOn) ?? leaveStart)));
  return { plan, personId: facts.personId, legalEntityId: facts.legalEntityId };
}

/** The pack's plan of a parental leave, for the form, before anything is saved. */
export const previewParentalLeave = defineQuery('time-off.previewParentalLeave', async (ctx, input: ParentalLeaveInput): Promise<ParentalPlan> => {
  const { plan, personId, legalEntityId } = await planFor(ctx, input);
  await authorize(ctx, { capability: MANAGE, subject: { personId, relationshipId: input.relationshipId, legalEntityId }, classes: ['time', 'health_occupational'] });
  return plan;
});

const subjectOf = (row: Pick<ParentalLeaveRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: parentalLeaveKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

function refuseErrors(plan: ParentalPlan): void {
  const error = plan.issues.find(issue => issue.level === 'error');
  if (error) throw refuse('domain_rule_violated', `parental.${error.code}`, null, { ...(error.params ?? {}) });
}

/** After the absence exists: protections that follow from the event. */
async function followProtections(ctx: CommandContext, context: LeaveContext, plan: ParentalPlan, eventOn: LocalDate | null, role: ParentRole, event: ParentalEvent): Promise<void> {
  if ((event === 'birth' || event === 'stillbirth') && role === 'birth_parent' && eventOn !== null) await closePregnancyWindows(ctx, context, eventOn);
  if (plan.typeCode === 'br.paternity') await proposeProtection(ctx, context, { kind: 'paternity_leave', startsOn: plan.startsOn, endsOn: plan.endsOn });
}

export interface ParentalLeaveResult {
  readonly absenceId: Id;
  readonly parentalLeaveId: Id;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly issues: ParentalPlan['issues'];
  readonly version: number;
}

/** Records a parental leave from its facts: the pack sets the end and the stretches. */
export const recordParentalLeave = defineCommand('time-off.recordParentalLeave', async (ctx, input: RecordParentalLeaveInput): Promise<ParentalLeaveResult> => {
  const { plan, personId, legalEntityId } = await planFor(ctx, input);
  await authorize(ctx, { capability: MANAGE, subject: { personId, relationshipId: input.relationshipId, legalEntityId }, classes: ['time', 'health_occupational'] });
  refuseErrors(plan);
  const recorded = await recordAbsence(ctx, {
    relationshipId: input.relationshipId,
    typeCode: plan.typeCode,
    startsOn: plan.startsOn,
    endsOn: plan.endsOn,
    expectedEnd: plan.endsOn,
    expectedEndEstimated: plan.issues.some(issue => issue.code === 'hospitalisation_open' || issue.code === 'birth_date_unknown'),
    note: input.note ?? null,
    ...(input.previewToken ? { previewToken: input.previewToken } : {}),
    ...(input.collision ? { collision: input.collision } : {}),
  });
  const context = await leaveContext(ctx, recorded.id, { lock: true });
  const evidence = input.evidence
    ? await storeDocument(ctx, { type: 'other', personId, relationshipId: input.relationshipId, legalEntityId, dataClass: 'personal_identity', file: input.evidence })
    : null;
  const row = await attachParental(ctx, context, input, plan, evidence?.id ?? null);
  return { absenceId: recorded.id, parentalLeaveId: row.id, startsOn: plan.startsOn, endsOn: plan.endsOn, issues: plan.issues, version: row.version };
});

/**
 * Makes a recorded absence a parental leave: its segments become the pack's stretches, the facts
 * are kept and the protections follow (the command's write path, also the demo's, whose absence the
 * absence core already recorded); access is the caller's.
 */
export async function attachParental(ctx: CommandContext, context: LeaveContext, input: ParentalLeaveInput, plan: ParentalPlan, evidenceDocumentId: Id | null): Promise<ParentalLeaveRow> {
  await retreatAbsence(ctx, context, plan.stretches, REASONS.parentalPlan);
  const facts = factsOf(input, false);
  const { absence } = context;
  const [row] = await ctx.tx.insert(timeOffParentalLeave).values({
    organizationId: ctx.organization.id,
    personId: absence.personId,
    relationshipId: absence.relationshipId,
    legalEntityId: absence.legalEntityId,
    absenceId: absence.id,
    event: input.event,
    role: input.role,
    expectedOn: facts.expectedOn,
    eventOn: facts.eventOn,
    extensionRequested: facts.extensionRequested,
    hospitalisationFrom: facts.hospitalisation?.from ?? null,
    dischargedOn: facts.hospitalisation?.dischargedOn ?? null,
    extraDays: 0,
    statutoryDays: plan.statutoryDays,
    extensionDays: plan.extensionDays,
    issues: [...plan.issues],
    evidenceDocumentId,
    pins: [...plan.pins],
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.parental_leave.recorded',
    subject: subjectOf(row!),
    changes: [{ table: timeOffParentalLeave, id: row!.id, fields: [timeOffParentalLeave.event, timeOffParentalLeave.statutoryDays, timeOffParentalLeave.extensionDays] }],
  });
  await followProtections(ctx, context, plan, facts.eventOn, input.role, input.event);
  return row!;
}

/** The pack's plan for a relationship's parental facts (the preview's and the demo's). */
export async function parentalPlanOf(ctx: OperationContext, input: ParentalLeaveInput): Promise<ParentalPlan> {
  return (await planFor(ctx, input)).plan;
}

export interface ParentalEventInput {
  readonly parentalLeaveId: Id;
  readonly eventOn?: LocalDate | null;
  readonly hospitalisationFrom?: LocalDate | null;
  readonly dischargedOn?: LocalDate | null;
  readonly previewToken?: string | null;
}

/** Records the birth or the discharge on a leave already recorded (send its version): the end moves as the pack says. */
export const recordParentalEvent = defineCommand('time-off.recordParentalEvent', async (ctx, input: ParentalEventInput): Promise<ParentalLeaveResult> => {
  const [row] = await ctx.tx.select().from(timeOffParentalLeave)
    .where(and(eq(timeOffParentalLeave.organizationId, ctx.organization.id), eq(timeOffParentalLeave.id, input.parentalLeaveId)))
    .for('update');
  if (!row) throw notFound('time_off_absence');
  ctx.expectVersion(row.version);
  const before = await leaveContext(ctx, row.absenceId);
  const next: ParentalLeaveInput = {
    relationshipId: row.relationshipId,
    event: row.event,
    role: row.role,
    expectedOn: row.expectedOn,
    eventOn: input.eventOn !== undefined ? input.eventOn : row.eventOn,
    leaveStart: before.absence.startsOn,
    extensionRequested: row.extensionRequested,
    hospitalisationFrom: input.hospitalisationFrom !== undefined ? input.hospitalisationFrom : row.hospitalisationFrom,
    dischargedOn: input.dischargedOn !== undefined ? input.dischargedOn : row.dischargedOn,
  };
  const { plan } = await planFor(ctx, next);
  await authorize(ctx, { capability: MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['time', 'health_occupational'] });
  refuseErrors(plan);
  if (plan.endsOn !== before.absence.endsOn) {
    await changeAbsence(ctx, {
      absenceId: row.absenceId,
      endsOn: plan.endsOn,
      expectedEnd: plan.endsOn,
      expectedEndEstimated: plan.issues.some(issue => issue.code === 'hospitalisation_open'),
      ...(input.previewToken ? { previewToken: input.previewToken } : {}),
    });
  }
  const context = await leaveContext(ctx, row.absenceId, { lock: true });
  await retreatAbsence(ctx, context, plan.stretches, REASONS.parentalPlan);
  const [updated] = await ctx.tx.update(timeOffParentalLeave).set({
    eventOn: date(next.eventOn),
    hospitalisationFrom: date(next.hospitalisationFrom),
    dischargedOn: date(next.dischargedOn),
    statutoryDays: plan.statutoryDays,
    extensionDays: plan.extensionDays,
    issues: [...plan.issues],
    pins: [...plan.pins],
    version: row.version + 1,
  }).where(eq(timeOffParentalLeave.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.parental_leave.event_recorded',
    subject: subjectOf(row),
    changes: [{ table: timeOffParentalLeave, id: row.id, fields: [timeOffParentalLeave.eventOn, timeOffParentalLeave.dischargedOn] }],
  });
  await followProtections(ctx, context, plan, date(next.eventOn), row.role, row.event);
  return { absenceId: row.absenceId, parentalLeaveId: row.id, startsOn: plan.startsOn, endsOn: plan.endsOn, issues: plan.issues, version: updated!.version };
});
