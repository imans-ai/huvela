import { and, eq } from 'drizzle-orm';
import { activeProfileKeys, linkedPersonOf } from '../../../kernel/access';
import { storeDocumentFor } from '../../../kernel/documents';
import { defineCommand, type CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { employmentContext } from '../../../kernel/structure';
import { Instant, LocalDate } from '../../../kernel/time';
import { getExternalParty } from '../../people';
import { exposureOf, safetyProfile } from '../../safety';
import { type ExamPurpose, purposes } from './ports';
import { appointment, exam, exemption, examException, intervalOverride, type Physician, type Procedure, protocol } from './schema';
import { audit, change, CONFIGURE, DETERMINE, editing, examKind, type Exam, findExam, history, MANAGE, OVERRIDE, readingDay, refuse, requirePermission, serving, type Subject, subjectOf, tenant, writeAccess } from './store';

type Occasion = { purpose: ExamPurpose; anchor: string; dueOn: LocalDate };
const actorId = (ctx: CommandContext) => ctx.actor.kind === 'machine' ? ctx.actor.principalId : ctx.actor.userId;
const text = (value: string) => value.trim().length > 0 && value.trim().length <= 250;

export function snapshot(physician: Physician): Physician {
  const { name, council, registration, jurisdiction } = physician;
  if (![name, council, registration, jurisdiction].every(text)) refuse('invalid_physician', 'invalid_input');
  return { name, council, registration, jurisdiction };
}

export async function physicianAccess(ctx: CommandContext, subject: Subject): Promise<void> {
  await writeAccess(ctx, DETERMINE, subject);
  if (ctx.actor.kind !== 'machine' && !(await activeProfileKeys(ctx)).includes('health_professional')) refuse('physician_required', 'no_permission');
}

function validateMonths(months: number): void {
  if (!Number.isInteger(months) || months < 1 || months > 120) refuse('invalid_interval', 'invalid_input');
}

type ProtocolInput = Pick<typeof protocol.$inferInsert, 'legalEntityId' | 'groupVersionId' | 'activity' | 'procedure' | 'purposes' | 'months' | 'programmeVersionId'> & { id?: Id };
export const saveProtocol = defineCommand('occupational-health.saveProtocol', async (ctx, input: ProtocolInput) => {
  requirePermission(ctx, CONFIGURE);
  validateMonths(input.months);
  if (Boolean(input.groupVersionId) === Boolean(input.activity) || !text(input.procedure) || !input.purposes.length || input.purposes.some(p => !purposes.includes(p))) refuse('invalid_protocol', 'invalid_input');
  await serving(ctx, input.legalEntityId, readingDay(ctx));
  const { id, legalEntityId, groupVersionId, activity, procedure, months, programmeVersionId } = input;
  const values = { legalEntityId, groupVersionId: groupVersionId ?? null, activity: activity ?? null, procedure, months, programmeVersionId, purposes: [...new Set(input.purposes)] };
  if (id) {
    const where = and(tenant(ctx, protocol), eq(protocol.id, id), eq(protocol.legalEntityId, legalEntityId));
    const [row] = await ctx.tx.select().from(protocol).where(where).for('update');
    if (!row) refuse('monitoring_protocol', 'not_found');
    ctx.expectVersion(row.version);
    const [saved] = await ctx.tx.update(protocol).set({ ...values, version: row.version + 1 }).where(where).returning();
    await audit(ctx, 'protocol.updated', id);
    return saved!;
  }
  const [saved] = await ctx.tx.insert(protocol).values({ ...values, organizationId: ctx.organization.id }).returning();
  await audit(ctx, 'protocol.saved', saved!.id);
  return saved!;
});

export const overrideInterval = defineCommand('occupational-health.overrideInterval', async (ctx, input: { relationshipId: Id; months: number; from: LocalDate; until: LocalDate; physician: Physician }) => {
  requirePermission(ctx, DETERMINE);
  validateMonths(input.months);
  const from = LocalDate.parse(input.from);
  const until = LocalDate.parse(input.until);
  if (until <= from) refuse('invalid_override_dates', 'invalid_input');
  const subject = await subjectOf(ctx, input.relationshipId, from);
  if (!subject) refuse('employment_relationship', 'not_found');
  await physicianAccess(ctx, subject);
  const [saved] = await ctx.tx.insert(intervalOverride).values({ organizationId: ctx.organization.id, relationshipId: subject.relationshipId, from, until, months: input.months, physician: snapshot(input.physician) }).returning();
  await audit(ctx, 'interval.overridden', saved!.id, subject);
  return saved!;
});

export async function ensureExam(ctx: CommandContext, subject: Subject, input: Occasion & { providerReference?: string }): Promise<Exam> {
  const dueOn = LocalDate.parse(input.dueOn);
  if (!purposes.includes(input.purpose) || !text(input.anchor)) refuse('invalid_exam_occasion', 'invalid_input');
  const { relationshipId, personId, legalEntityId } = subject;
  const anchor = input.purpose === 'admission' ? 'opening' : input.anchor;
  const where = and(tenant(ctx, exam), eq(exam.relationshipId, relationshipId), eq(exam.purpose, input.purpose), eq(exam.anchor, anchor));
  const [inserted] = await ctx.tx.insert(exam).values({ organizationId: ctx.organization.id, relationshipId, personId, legalEntityId, purpose: input.purpose, anchor, dueOn, state: 'required', procedures: [], periodicCoverage: false, providerReference: input.providerReference }).onConflictDoNothing().returning();
  if (inserted) {
    await audit(ctx, 'exam.opened', inserted.id, inserted);
    return inserted;
  }
  const [existing] = await ctx.tx.select().from(exam).where(where).for('update');
  if (!existing) refuse('occupational_exam', 'not_found');
  if (existing.state === 'cancelled' && !existing.referralId) return change(ctx, existing, { state: 'required', dueOn }, 'exam.reopened');
  await audit(ctx, 'exam.open_repeated', existing.id, existing);
  return existing;
}

export const openExam = defineCommand('occupational-health.openExam', async (ctx, input: Occasion & { relationshipId: Id }) => {
  requirePermission(ctx, MANAGE);
  const subject = await subjectOf(ctx, input.relationshipId, input.dueOn);
  if (!subject) refuse('employment_relationship', 'not_found');
  await writeAccess(ctx, MANAGE, subject);
  return ensureExam(ctx, subject, input.purpose === 'admission' ? { ...input, dueOn: subject.start } : input);
});

const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export const issueReferral = defineCommand('occupational-health.issueReferral', async (ctx, input: { examId: Id; clinicId: Id; workerName: string }) => {
  const row = await editing(ctx, input.examId);
  if (!['required', 'scheduled'].includes(row.state) || row.referralId) refuse('referral_not_available');
  const clinic = await getExternalParty(ctx, { partyId: input.clinicId });
  if (clinic.archived || !clinic.roles.includes('occupational_clinic')) refuse('occupational_clinic_required', 'invalid_input');
  if (!text(input.workerName)) refuse('invalid_worker_name', 'invalid_input');
  const exposure = await exposureOf(ctx, { relationshipId: row.relationshipId, date: row.dueOn });
  const placement = await people(ctx).workSetting(ctx, { relationshipId: row.relationshipId, on: row.dueOn });
  const lines = exposure.assignments.flatMap(group => [group.activities, ...group.hazards.map(hazard => hazard.code)]);
  const groupIds = new Set(exposure.assignments.map(group => group.groupVersionId));
  const protocols = await ctx.tx.select().from(protocol).where(and(tenant(ctx, protocol), eq(protocol.legalEntityId, row.legalEntityId)));
  const procedures = protocols.filter(item => item.groupVersionId && groupIds.has(item.groupVersionId) && item.purposes.includes(row.purpose)).map(item => item.procedure);
  const html = [clinic.name, input.workerName, typeof placement === 'object' && placement ? placement.establishmentId : '', row.purpose, row.dueOn, ...lines, ...new Set(procedures)].map(line => `<p>${escapeHtml(line)}</p>`).join('');
  const document = await storeDocumentFor(ctx, {
    type: 'other', personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId,
    subject: { kind: examKind, id: row.id }, dataClass: 'health_occupational',
    file: { name: 'exam-referral.html', bytes: new TextEncoder().encode(html), generated: 'text/html' },
  });
  return change(ctx, row, { clinicId: input.clinicId, referralId: document.id }, 'exam.referred');
});

type AppointmentInput = { examId: Id; at: Instant; place: string; state?: typeof appointment.$inferInsert.state; convocationId?: Id };

async function saveExamAppointment(ctx: CommandContext, row: Exam, input: AppointmentInput) {
  if (!['required', 'scheduled'].includes(row.state)) refuse('appointment_not_available');
  if (!text(input.place)) refuse('invalid_appointment', 'invalid_input');
  const state = input.state ?? 'scheduled';
  const at = Instant.parse(input.at);
  const cancelled = await ctx.tx.update(appointment).set({ state: 'cancelled' }).where(and(tenant(ctx, appointment), eq(appointment.examId, row.id), eq(appointment.state, 'scheduled'))).returning({ id: appointment.id });
  const [slot] = await ctx.tx.insert(appointment).values({ organizationId: ctx.organization.id, examId: row.id, at, place: input.place, state, convocationId: input.convocationId }).returning();
  const updated = await change(ctx, row, { state: state === 'scheduled' || state === 'attended' ? 'scheduled' : 'required' }, 'appointment.recorded', [
    { table: appointment, id: slot!.id, fields: [appointment.at, appointment.place, appointment.state, appointment.convocationId] },
    ...cancelled.map(({ id }) => ({ table: appointment, id, fields: [appointment.state] })),
  ]);
  return { ...updated, appointment: slot! };
}

export const recordAppointment = defineCommand('occupational-health.recordAppointment', async (ctx, input: AppointmentInput) =>
  saveExamAppointment(ctx, await editing(ctx, input.examId), input));

/** Services supplies logistics only; the clinical record remains in the exam owner's compartment. */
export async function bookExamAppointment(ctx: CommandContext, input: { appointmentId: Id; ownerRef: Id | null; relationshipId: Id; start: Instant; place: string | null }): Promise<void> {
  requirePermission(ctx, MANAGE);
  const row = input.ownerRef ? await findExam(ctx, input.ownerRef, true) : undefined;
  if (!row || row.relationshipId !== input.relationshipId) refuse('occupational_exam', 'not_found');
  await writeAccess(ctx, MANAGE, row);
  if (row.state === 'scheduled') {
    const [linked] = await ctx.tx.select({ id: appointment.id }).from(appointment).where(and(tenant(ctx, appointment), eq(appointment.examId, row.id),
      eq(appointment.convocationId, input.appointmentId), eq(appointment.state, 'scheduled')));
    if (!linked) refuse('appointment_not_available');
  }
  else if (row.state !== 'required') refuse('appointment_not_available');
  await saveExamAppointment(ctx, row, { examId: row.id, at: input.start, place: input.place ?? 'Occupational clinic', convocationId: input.appointmentId });
}

export async function recordExamAppointmentOutcome(ctx: CommandContext, input: { appointmentId: Id; ownerRef: Id | null; state: 'completed' | 'no_show' | 'cancelled' }): Promise<void> {
  if (!input.ownerRef) return;
  const row = await findExam(ctx, input.ownerRef, true);
  if (!row) return;
  const state = input.state === 'completed' ? 'attended' : input.state;
  const [changed] = await ctx.tx.update(appointment).set({ state }).where(and(tenant(ctx, appointment), eq(appointment.examId, row.id),
    eq(appointment.convocationId, input.appointmentId), eq(appointment.state, 'scheduled'))).returning({ id: appointment.id });
  if (!changed) return;
  await change(ctx, row, row.state === 'scheduled' && state !== 'attended' ? { state: 'required' } : {}, 'appointment.recorded', [
    { table: appointment, id: changed.id, fields: [appointment.state] },
  ]);
}

export async function perform(ctx: CommandContext, row: Exam, input: { performedOn: LocalDate; procedures: readonly Procedure[]; periodicCoverage?: boolean }) {
  if (!['required', 'scheduled', 'performed'].includes(row.state)) refuse('exam_not_performable');
  const performedOn = LocalDate.parse(input.performedOn);
  const procedures = input.procedures.map(({ code, performedOn: on }) => ({ code, performedOn: LocalDate.parse(on) }));
  if (procedures.some(p => !text(p.code) || p.performedOn > performedOn) || performedOn > readingDay(ctx)) refuse('invalid_procedure', 'invalid_input');
  if (input.periodicCoverage) {
    if (!['return', 'risk_change'].includes(row.purpose)) refuse('periodic_reuse_not_available');
    await physicianAccess(ctx, row);
  }
  const attended = await ctx.tx.update(appointment).set({ state: 'attended' }).where(and(tenant(ctx, appointment), eq(appointment.examId, row.id), eq(appointment.state, 'scheduled'))).returning({ id: appointment.id });
  return change(ctx, row, { state: 'performed', performedOn, procedures, periodicCoverage: input.periodicCoverage ?? row.periodicCoverage }, 'exam.performed',
    attended.map(({ id }) => ({ table: appointment, id, fields: [appointment.state] })));
}

export const recordPerformed = defineCommand('occupational-health.recordPerformed', async (ctx, input: { examId: Id; performedOn: LocalDate; procedures: readonly Procedure[]; periodicCoverage?: boolean }) => perform(ctx, await editing(ctx, input.examId), input));

export const confirmExemption = defineCommand('occupational-health.confirmExemption', async (ctx, input: { examId: Id }) => {
  const row = await editing(ctx, input.examId);
  const subject = await subjectOf(ctx, row.relationshipId, row.dueOn);
  if (row.purpose !== 'termination' || !subject?.end || !['required', 'scheduled'].includes(row.state)) refuse('exam_exemption_not_available');
  const endedOn = subject.end;
  const { establishment } = await employmentContext(ctx, { relationshipId: row.relationshipId, date: endedOn });
  if (establishment === 'unknown') refuse('exam_exemption_not_available');
  const profile = await safetyProfile(ctx, { establishmentId: establishment.id, date: endedOn });
  const { rules, pin } = await serving(ctx, row.legalEntityId, endedOn);
  const recent = (await history(ctx, row.relationshipId)).find(item => item.state === 'concluded' && item.performedOn && item.performedOn <= endedOn);
  const lastExamOn = recent?.performedOn;
  if (profile.riskGrade === null || !lastExamOn || !rules.terminationExempt(profile.riskGrade, LocalDate.daysBetween(lastExamOn, endedOn))) refuse('exam_exemption_not_available');
  await ctx.tx.insert(exemption).values({ organizationId: ctx.organization.id, examId: row.id, rule: `${pin}:${profile.riskDatasetVersion ?? 'documented'}`, lastExamOn, endedOn, riskGrade: profile.riskGrade, confirmedBy: actorId(ctx) });
  return change(ctx, row, { state: 'exempt' }, 'exam.exemption_confirmed');
});

export const recordException = defineCommand('occupational-health.recordException', async (ctx, input: { examId: Id; reasonClass: 'held_outside' | 'operational'; note: string; evidenceId: Id; followUpOn: LocalDate }) => {
  const row = await editing(ctx, input.examId, OVERRIDE);
  const date = readingDay(ctx);
  const viewer = await linkedPersonOf(ctx);
  const manager = viewer ? await people(ctx).managerOf(ctx, { relationshipId: row.relationshipId, on: date }) : null;
  const managerPerson = manager?.relationshipId ? (await people(ctx).employment(ctx, { relationshipId: manager.relationshipId }))?.personId : null;
  if (viewer && (viewer === row.personId || managerPerson === viewer)) refuse('exception_conflict', 'no_permission');
  if (!['required', 'scheduled', 'performed'].includes(row.state) || date < row.dueOn) refuse('exam_exception_not_available');
  const followUpOn = LocalDate.parse(input.followUpOn);
  if (followUpOn <= date || !text(input.note) || !['held_outside', 'operational'].includes(input.reasonClass)) refuse('invalid_exception', 'invalid_input');
  const [saved] = await ctx.tx.insert(examException).values({ organizationId: ctx.organization.id, examId: row.id, reasonClass: input.reasonClass, evidenceId: input.evidenceId, note: input.note, followUpOn, decidedBy: actorId(ctx) }).returning();
  await change(ctx, row, {}, 'exam.exception_recorded');
  return saved!;
});
