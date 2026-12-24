/**
 * Keeping an Absence's Formalities in line with the absence (ADR 0034): `syncAbsenceFormalities`
 * asks the pack which steps the absence requires now, counts each due date on the relationship's
 * calendar (with the explanation), and reconciles: new steps open, moved ones are redated, steps no
 * longer listed and still open become not applicable, and a completed filing whose reported facts
 * changed (another fingerprint) needs rework. It runs after every write to the absence and every
 * change of its Benefit or Return Case (the group reacts to their events) and is idempotent. On a
 * pack without Formalities nothing is listed.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type Calendar, addBusinessDays, calendarOfRelationship, isBusinessDay } from '../../../kernel/calendar';
import { capability, packFor, portFor } from '../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { Instant, LocalDate } from '../../../kernel/time';
import { type LeaveContext, isSickness, lastDayOf, leaveContext } from '../leaves/core';
import { leavesOf } from '../leaves/pack';
import { reportableOf } from '../leaves/reporting';
import { benefitCaseOf, splitOf } from '../leaves/sickness';
import { type FormalityChange, type WantedFormality, reconcile } from './domain/formalities';
import { formalityReopened } from './events';
import { formalityKind } from './kinds';
import { type DueRule, type FormalitySpec, type FormalitySubject, formalitiesPort } from './ports';
import { type DueExplanation, type FormalityRow, timeOffFormality } from './schema';

/** The facts the pack is told about an absence, and the dates its due rules count from. */
export interface SubjectFacts {
  readonly subject: Extract<FormalitySubject, { kind: 'absence' }>;
  readonly anchors: Readonly<Record<'start' | 'end' | 'return' | 'benefit_from' | 'recorded', LocalDate | null>>;
  /** The fingerprint of what the absence's filing would report now, or `null` when nothing is reportable. */
  readonly filingFingerprint: string | null;
}

async function subjectFacts(ctx: OperationContext, context: LeaveContext): Promise<SubjectFacts> {
  const { absence } = context;
  const last = lastDayOf(absence);
  const returnOn = absence.actualReturnOn ?? (last === null ? null : LocalDate.addDays(last, 1));
  const split = isSickness(absence.category) ? splitOf(context, await benefitCaseOf(ctx, absence.id)) : null;
  const leaves = leavesOf(context.entity, absence.startsOn);
  const returnExamRequired = leaves !== null && last !== null && leaves.returnExamRequired({ category: absence.category, startsOn: absence.startsOn, endsOn: last });
  const reportable = (await reportableOf(ctx, context)).filter(item => item.status === 'required' || item.status === 'needs_review');
  return {
    subject: {
      kind: 'absence',
      absenceId: absence.id,
      category: absence.category,
      typeCode: absence.typeCode,
      startsOn: absence.startsOn,
      endsOn: last,
      returnOn,
      benefitFrom: split?.benefitFrom ?? null,
      returnExamRequired,
      reportable: reportable.length > 0,
    },
    anchors: {
      start: absence.startsOn,
      end: last,
      return: returnOn,
      benefit_from: split?.benefitFrom ?? null,
      recorded: Instant.inZone(absence.recordedAt, context.entity.timeZone).date,
    },
    filingFingerprint: reportable.length > 0 ? reportable.map(item => item.fingerprint).sort().join('|') : null,
  };
}

/** The fingerprint a completed filing of the absence carries: what it reports now. */
export async function filingFingerprintOf(ctx: OperationContext, absenceId: Id): Promise<string | null> {
  const context = await leaveContext(ctx, absenceId, { open: false });
  return (await subjectFacts(ctx, context)).filingFingerprint;
}

const ruleText = (rule: DueRule): string => (rule.kind === 'none' ? 'none' : `${rule.anchor}:${rule.days}:${rule.unit}:${rule.roll}`);

/**
 * Counts a due date on a calendar (the relationship's for an absence, the Establishment's or the
 * Legal Entity's for a Collective Absence): business days skip non-working days; a roll goes back to
 * the previous banking day.
 */
export async function dueOf(ctx: OperationContext, calendarOn: (date: LocalDate) => Promise<Calendar>, rule: DueRule, anchors: SubjectFacts['anchors']): Promise<{ dueOn: LocalDate | null; explanation: DueExplanation }> {
  if (rule.kind === 'none') return { dueOn: null, explanation: { rule: 'none', anchorDate: null, calendarVersions: [] } };
  const anchor = anchors[rule.anchor];
  if (anchor === null) return { dueOn: null, explanation: { rule: ruleText(rule), anchorDate: null, calendarVersions: [] } };
  const versions = new Set<string>();
  let dueOn = LocalDate.addDays(anchor, rule.unit === 'calendar' ? rule.days : 0);
  if (rule.unit === 'business' || rule.roll === 'previous_business_day') {
    const calendar = await calendarOn(anchor);
    if (rule.unit === 'business') {
      const moved = await addBusinessDays(ctx, { calendar, from: anchor, days: rule.days, dayKind: 'labour' });
      if (moved.status === 'found') {
        dueOn = moved.date;
        for (const pin of moved.versions) versions.add(`${pin.key}@${pin.version}`);
      }
      else {
        dueOn = LocalDate.addDays(anchor, rule.days);
      }
    }
    if (rule.roll === 'previous_business_day') {
      for (let step = 0; step < 10; step += 1) {
        const day = await isBusinessDay(ctx, { calendar, date: dueOn, dayKind: 'banking' });
        if (day.status !== 'found') break;
        for (const pin of day.versions) versions.add(`${pin.key}@${pin.version}`);
        if (day.business) break;
        dueOn = LocalDate.addDays(dueOn, -1);
      }
    }
  }
  return { dueOn, explanation: { rule: ruleText(rule), anchorDate: anchor, calendarVersions: [...versions].sort() } };
}

const subjectOf = (row: Pick<FormalityRow, 'id' | 'legalEntityId' | 'personId' | 'relationshipId'>) => ({
  kind: formalityKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
});

async function apply(ctx: CommandContext, context: LeaveContext, specs: readonly FormalitySpec[], due: ReadonlyMap<string, { dueOn: LocalDate | null; explanation: DueExplanation }>, stored: readonly FormalityRow[], changes: readonly FormalityChange[]): Promise<void> {
  const { absence } = context;
  const pack = packFor(context.entity);
  for (const change of changes) {
    const spec = specs.find(item => item.code === change.code);
    const timing = due.get(change.code);
    const row = stored.find(item => item.code === change.code);
    if (change.action === 'open' && spec && timing) {
      const [created] = await ctx.tx.insert(timeOffFormality).values({
        organizationId: ctx.organization.id,
        subjectKind: 'absence',
        absenceId: absence.id,
        personId: absence.personId,
        relationshipId: absence.relationshipId,
        legalEntityId: absence.legalEntityId,
        code: spec.code,
        openCode: spec.sensitive ? null : spec.code,
        sensitive: spec.sensitive,
        kind: spec.kind,
        responsible: spec.responsible,
        pack: pack.code,
        packRelease: pack.release,
        dueOn: timing.dueOn,
        dueExplanation: timing.explanation,
        state: 'open',
      }).returning();
      await recordAuditEvent(ctx, { action: 'time-off.formality.opened', subject: subjectOf(created!), changes: [{ table: timeOffFormality, id: created!.id, fields: [timeOffFormality.code, timeOffFormality.state, timeOffFormality.dueOn] }] });
      continue;
    }
    if (!row) continue;
    if (change.action === 'redate' && timing) {
      await ctx.tx.update(timeOffFormality).set({ dueOn: timing.dueOn, dueExplanation: timing.explanation, version: row.version + 1 }).where(eq(timeOffFormality.id, row.id));
      await recordAuditEvent(ctx, { action: 'time-off.formality.redated', subject: subjectOf(row), changes: [{ table: timeOffFormality, id: row.id, fields: [{ column: timeOffFormality.dueOn, from: row.dueOn, to: timing.dueOn }] }] });
    }
    else if (change.action === 'reopen') {
      await ctx.tx.update(timeOffFormality).set({ state: 'needs_rework', previousFingerprint: change.previousFingerprint, version: row.version + 1 }).where(eq(timeOffFormality.id, row.id));
      await recordAuditEvent(ctx, { action: 'time-off.formality.reopened', subject: subjectOf(row), changes: [{ table: timeOffFormality, id: row.id, fields: [{ column: timeOffFormality.state, from: row.state, to: 'needs_rework' }] }] });
      await publish(ctx, formalityReopened, {
        subject: { kind: formalityKind, id: row.id },
        legalEntityId: row.legalEntityId,
        data: { formalityId: row.id, absenceId: row.absenceId, collectiveAbsenceId: row.collectiveAbsenceId, legalEntityId: row.legalEntityId },
      });
    }
    else if (change.action === 'not_applicable' || change.action === 'restore') {
      const state = change.action === 'restore' ? 'open' : 'not_applicable';
      await ctx.tx.update(timeOffFormality).set({
        state,
        ...(change.action === 'restore' && timing ? { dueOn: timing.dueOn, dueExplanation: timing.explanation } : {}),
        version: row.version + 1,
      }).where(eq(timeOffFormality.id, row.id));
      await recordAuditEvent(ctx, { action: `time-off.formality.${state}`, subject: subjectOf(row), changes: [{ table: timeOffFormality, id: row.id, fields: [{ column: timeOffFormality.state, from: row.state, to: state }] }] });
    }
  }
}

/** Re-lists the Formalities of one absence and reconciles the stored ones. Idempotent. */
export async function syncAbsenceFormalities(ctx: CommandContext, absenceId: Id): Promise<void> {
  const context = await leaveContext(ctx, absenceId, { lock: true, open: false });
  const { absence } = context;
  const stored = await ctx.tx.select().from(timeOffFormality)
    .where(and(eq(timeOffFormality.organizationId, ctx.organization.id), eq(timeOffFormality.absenceId, absence.id)))
    .for('update');
  const live = absence.state === 'reported' || absence.state === 'confirmed';
  const supported = capability(context.entity, formalitiesPort, absence.startsOn).level !== 'unsupported';
  let specs: readonly FormalitySpec[] = [];
  let filingFingerprint: string | null = null;
  const due = new Map<string, { dueOn: LocalDate | null; explanation: DueExplanation }>();
  if (live && supported && !absence.evidenceOnly) {
    const facts = await subjectFacts(ctx, context);
    filingFingerprint = facts.filingFingerprint;
    specs = portFor(context.entity, formalitiesPort, absence.startsOn).formalities(facts.subject);
    const calendarOn = (date: LocalDate) => calendarOfRelationship(ctx, { relationshipId: absence.relationshipId, date });
    for (const spec of specs) due.set(spec.code, await dueOf(ctx, calendarOn, spec.due, facts.anchors));
  }
  const wanted: WantedFormality[] = specs.map(spec => ({
    code: spec.code,
    dueOn: due.get(spec.code)?.dueOn ?? null,
    fingerprint: spec.kind === 'filing' ? filingFingerprint : null,
  }));
  const changes = reconcile(stored.map(row => ({ code: row.code, state: row.state, dueOn: row.dueOn, fingerprint: row.fingerprint })), wanted);
  if (changes.length > 0) await apply(ctx, context, specs, due, stored, changes);
}
