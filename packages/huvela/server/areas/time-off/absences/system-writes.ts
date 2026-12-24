/**
 * The area's own write path for absences, for writes no HR user makes through a screen: the effect
 * of an approved request or a programming, a cancellation decided by a request's own rules, a
 * reaction to another area's event, a Collective Absence, a gap classification, and the demo.
 * Internal to the `time-off` area: other groups import this file; other areas never reach it.
 *
 * The caller has decided the authority before it calls (an Approval Case already carries it; a
 * reaction runs as the area), so no Host Permission and no preview token is asked. Everything else
 * is the HR commands' rules: the pack's split and treatment, overlap and collisions, superseding
 * segments, the two-Change Timeline writes, audit and events. The past-period guard stays: a write
 * that lands in a locked period of any owner is refused with `locked_period`, and HR records it
 * with `huvela.time_off.backdate` instead.
 */
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, Context } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { locksTouching } from '../../../kernel/periods';
import { LocalDate } from '../../../kernel/time';
import { resolveAbsenceType } from '../types';
import {
  type NewAbsenceOrigin, type RecordAbsenceInput, applyExisting, eventData, prepareExisting, prepareRecord, relationshipFacts, segmentChanges, stretchOfRow,
  subjectOf, updateAbsence, writeCorrection, writeNewAbsence,
} from './commands';
import { type DateInterval, intervalOf } from './domain/segments';
import { refuse } from './errors';
import { absenceCancelled, absenceChanged, absenceCorrected } from './events';
import { absenceKind } from './kinds';
import { quantityOf } from './planning';
import type { PlannedSegment } from './ports';
import { type AbsenceRow, findAbsence, lockRelationship, segmentsOf } from './rows';
import { occurrenceColumns } from './occurrence';
import { type AbsenceOrigin, type OccurrenceRef, timeOffAbsence, timeOffAbsenceSegment } from './schema';
import { ABSENCE_TIMELINE } from './timelines';
import { writeProjection } from './writer';
import { compensatoryBank } from './handoffs/ports';

const actorName = (ctx: Context): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** What the area records for itself: an HR record's input, where it came from, and its state. */
export interface AreaRecordInput extends Omit<RecordAbsenceInput, 'previewToken'>, NewAbsenceOrigin {
  readonly origin: AbsenceOrigin;
}

async function refuseLocked(ctx: CommandContext, relationshipId: Id, touched: DateInterval): Promise<void> {
  const locks = await locksTouching(ctx, { timeline: ABSENCE_TIMELINE, subjectId: relationshipId, interval: touched });
  if (locks.length > 0) throw refuse('domain_rule_violated', 'locked_period', null, { from: touched.from });
}

/** Records an absence for the area (see the file comment). Returns the absence row as written. */
export async function recordForArea(ctx: CommandContext, input: AreaRecordInput): Promise<AbsenceRow> {
  await lockRelationship(ctx, input.relationshipId);
  const prepared = await prepareRecord(ctx, input);
  await refuseLocked(ctx, input.relationshipId, prepared.touched);
  return writeNewAbsence(ctx, prepared, input);
}

/**
 * Records several absences of one relationship for the area, all or none: each is prepared and
 * checked against the locks before any is written, so a collision or a locked period refuses the
 * whole set with nothing written (a member of a Collective Absence). The stretches must not overlap
 * one another.
 */
export async function recordAllForArea(ctx: CommandContext, inputs: readonly AreaRecordInput[]): Promise<AbsenceRow[]> {
  const relationshipId = inputs[0]?.relationshipId;
  if (relationshipId === undefined) return [];
  if (inputs.some(input => input.relationshipId !== relationshipId)) throw new TypeError('recordAllForArea writes the absences of one relationship');
  await lockRelationship(ctx, relationshipId);
  const prepared: { input: AreaRecordInput; plan: Awaited<ReturnType<typeof prepareRecord>> }[] = [];
  for (const input of inputs) {
    const plan = await prepareRecord(ctx, input);
    await refuseLocked(ctx, relationshipId, plan.touched);
    prepared.push({ input, plan });
  }
  const rows: AbsenceRow[] = [];
  for (const { input, plan } of prepared) rows.push(await writeNewAbsence(ctx, plan, input));
  return rows;
}

async function openForArea(ctx: CommandContext, absenceId: Id): Promise<AbsenceRow | null> {
  const peek = await findAbsence(ctx, absenceId);
  await lockRelationship(ctx, peek.relationshipId);
  const absence = await findAbsence(ctx, absenceId, { lock: true });
  if (absence.state === 'cancelled' || absence.state === 'dismissed') return null;
  return absence;
}

/**
 * Cancels an absence for the area: it will not happen (or, once started, it was recorded for days
 * that are no longer the relationship's). Idempotent: an absence already closed is left alone and
 * `null` is returned.
 */
export async function cancelForArea(ctx: CommandContext, input: { absenceId: Id; reason: string }): Promise<AbsenceRow | null> {
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const absence = await openForArea(ctx, input.absenceId);
  if (!absence) return null;
  const facts = await relationshipFacts(ctx, absence.relationshipId);
  const touched = intervalOf(absence);
  if (!absence.evidenceOnly) await refuseLocked(ctx, absence.relationshipId, touched);
  const updated = await updateAbsence(ctx, absence, { state: 'cancelled', cancelReason: reason });
  if (absence.category === 'compensatory') await compensatoryBank()?.release(ctx, { sourceRef: absence.id });
  if (!absence.evidenceOnly) {
    await writeProjection(ctx, { relationshipId: absence.relationshipId, interval: touched, mode: absence.startsOn > facts.today ? 'change' : 'correction', reason, relationshipStart: facts.start });
  }
  await recordAuditEvent(ctx, { action: 'time-off.absence.cancelled', subject: subjectOf(updated), reason, changes: [{ table: timeOffAbsence, id: updated.id, fields: [{ column: timeOffAbsence.state, from: absence.state, to: 'cancelled' }] }] });
  await publish(ctx, absenceCancelled, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, touched) });
  return updated;
}

/** JSON with object keys sorted: a treatment read back from `jsonb` has its keys in another order. */
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

const sameTreatment = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/**
 * Re-treats a whole-day absence from facts the core's split does not know (a benefit decision, a
 * parental plan, a clinical link): the planned stretches, which must cover the absence's dates,
 * become its believed segments as a Correction. A planned stretch equal to a believed segment (same
 * kind, dates and treatment, with the type's pin as the core adds it) is kept; every other believed
 * segment is superseded by the planned one that starts on its first day, or removed. The Timeline
 * is corrected over the dates whose segments changed, which raises Period Impacts where owners
 * pinned them; the absence's version is raised, the change audited and published as
 * `absence.corrected`. Returns whether anything changed. A partial-day absence is left alone.
 */
export async function retreatForArea(ctx: CommandContext, input: { absenceId: Id; segments: readonly PlannedSegment[]; reason: string }): Promise<boolean> {
  const absence = await openForArea(ctx, input.absenceId);
  if (!absence || absence.dayPart !== 'full' || input.segments.length === 0) return false;
  const type = await resolveAbsenceType(ctx, { code: absence.typeCode, legalEntityId: absence.legalEntityId, on: absence.startsOn });
  const planned = input.segments.map(segment => ({ ...segment, treatment: type.pin ? { ...segment.treatment, pins: [...segment.treatment.pins, type.pin] } : segment.treatment }));
  const current = await segmentsOf(ctx, [absence.id]);
  const kept = new Set<Id>();
  const fresh: typeof planned = [];
  for (const plan of planned) {
    const same = current.find(segment => !kept.has(segment.id) && segment.kind === plan.kind && segment.startsOn === plan.startsOn && segment.endsOn === plan.endsOn
      && sameTreatment(segment.treatment, plan.treatment));
    if (same) kept.add(same.id);
    else fresh.push(plan);
  }
  const leftovers = current.filter(segment => !kept.has(segment.id));
  if (fresh.length === 0 && leftovers.length === 0) return false;

  const now = ctx.clock.now();
  const by = actorName(ctx);
  const rows: (typeof timeOffAbsenceSegment.$inferInsert)[] = [];
  let sequence = current.reduce((max, segment) => Math.max(max, segment.sequence), 0);
  const unplaced = [...leftovers];
  for (const plan of fresh) {
    const replaced = unplaced.find(segment => segment.startsOn === plan.startsOn) ?? null;
    if (replaced) unplaced.splice(unplaced.indexOf(replaced), 1);
    const stretch = { startsOn: plan.startsOn, endsOn: plan.endsOn, dayPart: 'full' as const, startTime: null, endTime: null };
    const { quantity, basis } = await quantityOf(ctx, { relationshipId: absence.relationshipId, type, stretch });
    sequence += 1;
    rows.push({
      organizationId: ctx.organization.id,
      absenceId: absence.id,
      relationshipId: absence.relationshipId,
      sequence: replaced?.sequence ?? sequence,
      ...stretch,
      quantity,
      unit: absence.unit,
      quantityBasis: basis,
      kind: plan.kind,
      treatment: plan.treatment,
      status: plan.treatment.status,
      supersedes: replaced?.id ?? null,
      removed: false,
      reason: input.reason,
      recordedAt: now,
      recordedBy: by,
    });
  }
  for (const gone of unplaced) {
    rows.push({
      organizationId: ctx.organization.id,
      absenceId: absence.id,
      relationshipId: absence.relationshipId,
      sequence: gone.sequence,
      startsOn: gone.startsOn,
      endsOn: gone.endsOn,
      dayPart: gone.dayPart,
      startTime: gone.startTime,
      endTime: gone.endTime,
      quantity: gone.quantity,
      unit: gone.unit,
      quantityBasis: gone.quantityBasis,
      kind: gone.kind,
      treatment: gone.treatment,
      status: gone.status,
      supersedes: gone.id,
      removed: true,
      reason: input.reason,
      recordedAt: now,
      recordedBy: by,
    });
  }
  const written = await ctx.tx.insert(timeOffAbsenceSegment).values(rows).returning({ id: timeOffAbsenceSegment.id });

  const changed = [...fresh.map(plan => ({ from: plan.startsOn, to: plan.endsOn })), ...leftovers.map(segment => ({ from: segment.startsOn, to: segment.endsOn }))];
  const from = changed.map(item => item.from).reduce((a, b) => LocalDate.min(a, b));
  const ends = changed.map(item => item.to);
  const to = ends.some(end => end === null) ? null : LocalDate.addDays(ends.reduce<LocalDate>((a, b) => LocalDate.max(a, b ?? a), from), 1);
  const touched: DateInterval = { from, to };
  const updated = await updateAbsence(ctx, absence, {});
  if (!absence.evidenceOnly) {
    const facts = await relationshipFacts(ctx, absence.relationshipId);
    await writeProjection(ctx, { relationshipId: absence.relationshipId, interval: touched, mode: 'correction', reason: input.reason, relationshipStart: facts.start });
  }
  await recordAuditEvent(ctx, {
    action: 'time-off.absence.retreated',
    subject: subjectOf(updated),
    reason: input.reason,
    changes: [{ table: timeOffAbsence, id: updated.id, fields: [{ column: timeOffAbsence.version, from: absence.version, to: updated.version }] }, ...segmentChanges(written.map(row => row.id))],
  });
  await publish(ctx, absenceCorrected, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, touched) });
  return true;
}

/**
 * Confirms a `reported` absence for the area (a certificate accepted for a worker's notice): the
 * module map's `confirmAbsence` without HR's Permission, which the caller's own rule replaced. An
 * absence already confirmed (or closed) is left alone and `null` is returned. The HR command of the
 * absences group uses the same write.
 */
export async function confirmForArea(ctx: CommandContext, input: { absenceId: Id }): Promise<AbsenceRow | null> {
  const absence = await openForArea(ctx, input.absenceId);
  if (!absence || absence.state !== 'reported') return null;
  const updated = await updateAbsence(ctx, absence, { state: 'confirmed' });
  await recordAuditEvent(ctx, {
    action: 'time-off.absence.confirmed',
    subject: subjectOf(updated),
    changes: [{ table: timeOffAbsence, id: updated.id, fields: [{ column: timeOffAbsence.state, from: 'reported', to: 'confirmed' }] }],
  });
  await publish(ctx, absenceChanged, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, intervalOf(updated)) });
  return updated;
}

/**
 * Ends an absence on `lastDay` for the area (a termination that falls inside it, an amendment that
 * shortens it): a Change of reality, with the reason. An absence already ending by then is left
 * alone and `null` is returned; one that would end before it starts is cancelled.
 */
export async function truncateForArea(ctx: CommandContext, input: { absenceId: Id; lastDay: LocalDate; reason: string }): Promise<AbsenceRow | null> {
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const lastDay = LocalDate.parse(input.lastDay);
  const absence = await openForArea(ctx, input.absenceId);
  if (!absence) return null;
  if (absence.endsOn !== null && absence.endsOn <= lastDay) return null;
  if (lastDay < absence.startsOn) return cancelForArea(ctx, { absenceId: absence.id, reason });
  const prepared = await prepareExisting(ctx, absence, { ...stretchOfRow(absence), endsOn: lastDay }, { mode: 'change' });
  if (!absence.evidenceOnly) await refuseLocked(ctx, absence.relationshipId, prepared.touched);
  const { row: updated, segments } = await applyExisting(ctx, prepared, absence, {
    interruptedOn: LocalDate.addDays(lastDay, 1),
    interruptionCause: reason,
    ...(absence.expectedEnd !== null && absence.expectedEnd > lastDay ? { expectedEnd: lastDay } : {}),
  }, { reason });
  await recordAuditEvent(ctx, {
    action: 'time-off.absence.interrupted',
    subject: subjectOf(updated),
    reason,
    changes: [{ table: timeOffAbsence, id: updated.id, fields: [timeOffAbsence.endsOn, timeOffAbsence.interruptedOn] }, ...segmentChanges(segments)],
  });
  await publish(ctx, absenceChanged, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, prepared.touched) });
  return updated;
}

/**
 * Corrects an absence to another type for the area (the demo's sickness whose occupational nexus
 * was recognised): the HR Correction's write, with its nexus rule and event, without HR's
 * Permission or preview, and refused in a locked period; an Occurrence Reference given is recorded
 * with it. An absence already of that type (or
 * closed) is left alone and `null` is returned.
 */
export async function correctForArea(ctx: CommandContext, input: { absenceId: Id; typeCode: string; reason: string; occurrenceRef?: OccurrenceRef | null }): Promise<AbsenceRow | null> {
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const absence = await openForArea(ctx, input.absenceId);
  if (!absence || absence.typeCode === input.typeCode) return null;
  const prepared = await prepareExisting(ctx, absence, stretchOfRow(absence), { mode: 'correction', typeCode: input.typeCode });
  if (!absence.evidenceOnly) await refuseLocked(ctx, absence.relationshipId, prepared.touched);
  return writeCorrection(ctx, prepared, absence, reason, input.occurrenceRef === undefined ? {} : occurrenceColumns(input.occurrenceRef));
}
