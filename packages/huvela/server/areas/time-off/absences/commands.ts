/**
 * Recording absences (ADR 0030, ADR 0032, ADR 0034): the HR commands that write Absences, their
 * immutable segments and the Absence Timeline.
 *
 * - `previewAbsenceChange(ctx, change)`: what a write would do (the dates it touches, the closed
 *   periods of every owner it lands in, the segments, the collisions) and a token. A write whose
 *   dates start before today carries the token, and fails if anything moved since.
 * - `recordAbsence`, `changeAbsence` (extend, shorten, record the return), `interruptAbsence`,
 *   `correctAbsence` (it was recorded wrongly: a Correction), `cancelAbsence`.
 * - The first two take an opaque Occurrence Reference; a Correction from a sickness to a work
 *   accident records a recognised occupational nexus and publishes it once.
 *
 * Hidden: the type's resolution and the pack's split and treatment, pinned on each segment; the
 * quantity in the type's unit; the overlap rule and the pack's collision answer (interrupt the
 * running absence, keep the incoming one as evidence only, or refuse); superseding segments instead
 * of editing them; the two-Change Timeline writes; the backdate rule (a write touching a locked
 * period of any owner needs `huvela.time_off.backdate`); audit and events. Recording what actually
 * happened is never blocked by a statutory check (ADR 0034): only by overlap, the shape of the
 * dates and access.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { type LockTouch, locksTouching } from '../../../kernel/periods';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, type LocalTime } from '../../../kernel/time';
import { type ResolvedAbsenceType, resolveAbsenceType } from '../types';
import { BACKDATE, MANAGE, authorizeAbout } from './access';
import {
  type DateInterval, type DayPartCode, type Stretch, checkStretch, collides, dayAfter, intervalOf, union,
} from './domain/segments';
import { shownFields } from './domain/visibility';
import { notFound, refuse } from './errors';
import { absenceCancelled, absenceChanged, absenceCorrected, absenceNexusRecognised, absenceRecorded, absenceReturnRecorded } from './events';
import { absenceKind, todayIn } from './kinds';
import { type SegmentPlan, planSegments } from './planning';
import { previewToken } from './preview';
import { occurrenceColumns, occurrenceRefOf } from './occurrence';
import { type CollisionOutcome, absenceCollisionsPort } from './ports';
import { type AbsenceRow, type LiveSegment, findAbsence, liveSegmentsOf, lockRelationship, segmentsOf } from './rows';
import { type AbsenceOrigin, type OccurrenceRef, timeOffAbsence, timeOffAbsenceSegment } from './schema';
import { ABSENCE_TIMELINE } from './timelines';
import { writeProjection } from './writer';
import { compensatoryBank } from './handoffs/ports';

// ---------------------------------------------------------------------------------------------
// Inputs

export interface StretchInput {
  readonly startsOn: LocalDate;
  /** Last day, inclusive; `null` or left out for an open end where the type allows it. */
  readonly endsOn?: LocalDate | null;
  readonly dayPart?: DayPartCode;
  readonly startTime?: LocalTime | null;
  readonly endTime?: LocalTime | null;
}

export interface RecordAbsenceInput extends StretchInput {
  readonly relationshipId: Id;
  readonly typeCode: string;
  readonly expectedEnd?: LocalDate | null;
  readonly expectedEndEstimated?: boolean;
  readonly note?: string | null;
  readonly packData?: Readonly<Record<string, unknown>> | null;
  /** Employer-paid days a linked earlier spell already used; 0 by default. */
  readonly employerPaidDaysUsed?: number;
  /** The Safety Occurrence or Accident Report the absence follows: stored as given, never resolved. */
  readonly occurrenceRef?: OccurrenceRef | null;
  /** When the pack refuses a collision, HR may record it as an interruption of the running absence, with a reason. */
  readonly collision?: { readonly resolution: 'interrupt'; readonly reason: string } | null;
  /** From `previewAbsenceChange`; required when the dates start before today. */
  readonly previewToken?: string | null;
}

export interface ChangeAbsenceInput {
  readonly absenceId: Id;
  /** A new last day (extend or shorten), or `null` to open the end; left out to keep it. */
  readonly endsOn?: LocalDate | null;
  readonly expectedEnd?: LocalDate | null;
  readonly expectedEndEstimated?: boolean;
  /** The day the person came back: the absence ends the day before. */
  readonly actualReturnOn?: LocalDate | null;
  readonly note?: string | null;
  /** A new Occurrence Reference, `null` to remove it; left out to keep it. */
  readonly occurrenceRef?: OccurrenceRef | null;
  readonly previewToken?: string | null;
}

export interface InterruptAbsenceInput {
  readonly absenceId: Id;
  /** The first day the absence no longer holds. */
  readonly on: LocalDate;
  readonly cause: string;
  readonly reason?: string | null;
  readonly previewToken?: string | null;
}

export interface CorrectAbsenceInput extends Partial<StretchInput> {
  readonly absenceId: Id;
  readonly typeCode?: string;
  /** Why the record was wrong. Required. */
  readonly reason: string;
  readonly previewToken?: string | null;
}

export interface CancelAbsenceInput {
  readonly absenceId: Id;
  readonly reason: string;
  readonly previewToken?: string | null;
}

export type AbsenceChange
  = | ({ readonly action: 'record' } & RecordAbsenceInput)
    | ({ readonly action: 'change' } & ChangeAbsenceInput)
    | ({ readonly action: 'interrupt' } & InterruptAbsenceInput)
    | ({ readonly action: 'correct' } & CorrectAbsenceInput)
    | ({ readonly action: 'cancel' } & CancelAbsenceInput);

/** What a command answers: the absence as it now stands. */
export interface AbsenceResult {
  readonly id: Id;
  readonly version: number;
  readonly state: AbsenceRow['state'];
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
}

const resultOf = (row: AbsenceRow): AbsenceResult => ({ id: row.id, version: row.version, state: row.state, startsOn: row.startsOn, endsOn: row.endsOn });

// ---------------------------------------------------------------------------------------------
// Context of a relationship

export interface RelationshipFacts {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
  readonly entity: Awaited<ReturnType<typeof getLegalEntity>>;
  readonly today: LocalDate;
}

export async function relationshipFacts(ctx: OperationContext, relationshipId: Id): Promise<RelationshipFacts> {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  if (!facts) throw notFound('relationship');
  const entity = await getLegalEntity(ctx, { id: facts.legalEntityId });
  return { ...facts, entity, today: todayIn(ctx, entity.timeZone) };
}

function stretchOf(input: StretchInput): Stretch {
  return {
    startsOn: LocalDate.parse(input.startsOn),
    endsOn: input.endsOn ? LocalDate.parse(input.endsOn) : null,
    dayPart: input.dayPart ?? 'full',
    startTime: input.startTime ?? null,
    endTime: input.endTime ?? null,
  };
}

function checkShape(stretch: Stretch, type: ResolvedAbsenceType, facts: RelationshipFacts): void {
  checkStretch(stretch, { openEndAllowed: type.attributes.openEnd, partialAllowed: type.attributes.partialDays });
  if (stretch.dayPart === 'interval' && type.attributes.unit !== 'hours') throw refuse('invalid_input', 'interval_needs_hours', ['dayPart']);
  if (stretch.startsOn < facts.start) throw refuse('invalid_input', 'outside_relationship', ['startsOn'], { start: facts.start });
  if (facts.end !== null && (stretch.endsOn === null || stretch.endsOn > facts.end)) {
    throw refuse('invalid_input', 'outside_relationship', ['endsOn'], { end: facts.end });
  }
}

// ---------------------------------------------------------------------------------------------
// Collisions

export interface Interruption {
  readonly absence: AbsenceRow;
  /** The first day the running absence no longer holds. */
  readonly on: LocalDate;
  readonly outcome: CollisionOutcome;
}

export interface CollisionPlan {
  readonly evidenceOnly: boolean;
  readonly interruptions: readonly Interruption[];
  readonly answers: readonly { readonly absenceId: Id; readonly outcome: CollisionOutcome; readonly reasonKey: string }[];
}

/** What the pack says about every live absence the new stretch collides with, and what follows. */
function planCollisions(input: {
  readonly stretch: Stretch;
  readonly type: ResolvedAbsenceType;
  readonly live: readonly LiveSegment[];
  readonly entity: { readonly country: string };
  readonly override: RecordAbsenceInput['collision'];
}): CollisionPlan {
  const colliding = new Map<Id, AbsenceRow>();
  for (const segment of input.live) if (collides(input.stretch, segment)) colliding.set(segment.absence.id, segment.absence);
  if (colliding.size === 0) return { evidenceOnly: false, interruptions: [], answers: [] };
  const answers: CollisionPlan['answers'][number][] = [];
  const interruptions: Interruption[] = [];
  let evidenceOnly = true;
  for (const running of colliding.values()) {
    const answer = portFor(input.entity, absenceCollisionsPort, input.stretch.startsOn).resolveCollision(
      { typeCode: running.typeCode, category: running.category, startsOn: running.startsOn, endsOn: running.endsOn },
      { typeCode: input.type.code, category: input.type.attributes.category, startsOn: input.stretch.startsOn, endsOn: input.stretch.endsOn },
    );
    answers.push({ absenceId: running.id, outcome: answer.outcome, reasonKey: answer.reasonKey });
    if (answer.outcome === 'evidence_only') continue;
    evidenceOnly = false;
    const interrupts = answer.outcome === 'interrupt_return' || answer.outcome === 'interrupt_forfeit'
      || (input.override?.resolution === 'interrupt' && input.override.reason.trim() !== '');
    if (!interrupts) {
      throw refuse('domain_rule_violated', answer.outcome === 'needs_review' ? 'collision_needs_review' : 'overlap', ['startsOn'], { startsOn: running.startsOn, reasonKey: answer.reasonKey });
    }
    if (running.startsOn >= input.stretch.startsOn) throw refuse('domain_rule_violated', 'cannot_interrupt_before_start', ['startsOn'], { startsOn: running.startsOn });
    interruptions.push({ absence: running, on: input.stretch.startsOn, outcome: answer.outcome === 'refuse' || answer.outcome === 'needs_review' ? 'interrupt_return' : answer.outcome });
  }
  return { evidenceOnly, interruptions, answers };
}

// ---------------------------------------------------------------------------------------------
// Segments

const actorId = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

const sameSlot = (a: { kind: string; startsOn: LocalDate; endsOn: LocalDate | null; dayPart: string }, b: { kind: string; startsOn: LocalDate; endsOn: LocalDate | null; dayPart: string }) =>
  a.kind === b.kind && a.startsOn === b.startsOn && a.endsOn === b.endsOn && a.dayPart === b.dayPart;

/**
 * Makes the believed segments of an absence the planned ones. A segment that is still planned the
 * same is kept with its pinned treatment (unless `replaceAll`, for a Correction); one whose stretch
 * moved is superseded by its new row; one that is gone is superseded by a removal.
 */
async function rewriteSegments(ctx: CommandContext, absence: AbsenceRow, plans: readonly SegmentPlan[], options: { replaceAll: boolean; reason: string | null }): Promise<readonly Id[]> {
  const current = await segmentsOf(ctx, [absence.id]);
  const now = ctx.clock.now();
  const by = actorId(ctx);
  const kept = new Set<Id>();
  const placed = new Set<number>();
  if (!options.replaceAll) {
    plans.forEach((plan, index) => {
      const same = current.find(segment => !kept.has(segment.id) && sameSlot(segment, plan));
      if (same) {
        kept.add(same.id);
        placed.add(index);
      }
    });
  }
  const leftovers = current.filter(segment => !kept.has(segment.id));
  const rows: (typeof timeOffAbsenceSegment.$inferInsert)[] = [];
  plans.forEach((plan, index) => {
    if (placed.has(index)) return;
    const replaced = leftovers.find(segment => segment.kind === plan.kind && segment.startsOn === plan.startsOn) ?? null;
    if (replaced) leftovers.splice(leftovers.indexOf(replaced), 1);
    rows.push({
      organizationId: ctx.organization.id,
      absenceId: absence.id,
      relationshipId: absence.relationshipId,
      sequence: index + 1,
      startsOn: plan.startsOn,
      endsOn: plan.endsOn,
      dayPart: plan.dayPart,
      startTime: plan.startTime,
      endTime: plan.endTime,
      quantity: plan.quantity,
      unit: absence.unit,
      quantityBasis: plan.basis,
      kind: plan.kind,
      treatment: plan.treatment,
      status: plan.treatment.status,
      supersedes: replaced?.id ?? null,
      removed: false,
      reason: options.reason,
      recordedAt: now,
      recordedBy: by,
    });
  });
  for (const gone of leftovers) {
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
      reason: options.reason,
      recordedAt: now,
      recordedBy: by,
    });
  }
  if (rows.length === 0) return [];
  const written = await ctx.tx.insert(timeOffAbsenceSegment).values(rows).returning({ id: timeOffAbsenceSegment.id });
  return written.map(row => row.id);
}

/** The audit lines of segment rows a command wrote: each new row is named, so the trail covers it. */
export const segmentChanges = (ids: readonly Id[]) => ids.map(id => ({ table: timeOffAbsenceSegment, id, fields: [timeOffAbsenceSegment.startsOn, timeOffAbsenceSegment.endsOn] }));

export async function updateAbsence(ctx: CommandContext, row: AbsenceRow, changes: Partial<typeof timeOffAbsence.$inferInsert>): Promise<AbsenceRow> {
  const [updated] = await ctx.tx.update(timeOffAbsence).set({ ...changes, version: row.version + 1 })
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.id, row.id)))
    .returning();
  if (!updated) throw notFound('absence');
  return updated;
}

// ---------------------------------------------------------------------------------------------
// The backdate rule

/** The preview of a write: what it touches and whether it may proceed for this viewer. */
export interface AbsencePreview {
  readonly action: AbsenceChange['action'];
  readonly relationshipId: Id;
  /** The dates whose Absence Timeline value changes, `to` excluded. */
  readonly touched: DateInterval;
  /** Whether the dates start before today in the Legal Entity's zone. */
  readonly retroactive: boolean;
  /** The closed periods of every owner the write lands in. */
  readonly locks: readonly LockTouch[];
  /** Whether a lock is touched, so the write needs `huvela.time_off.backdate`. */
  readonly needsBackdate: boolean;
  /** Whether this viewer may proceed. */
  readonly allowed: boolean;
  /** The segments the absence will have, with quantity and treatment. */
  readonly segments: readonly SegmentPlan[];
  /** The pack's answers about colliding absences. */
  readonly collisions: CollisionPlan['answers'];
  readonly evidenceOnly: boolean;
  readonly token: string;
}

export interface Prepared {
  readonly facts: RelationshipFacts;
  readonly absence: AbsenceRow | null;
  readonly type: ResolvedAbsenceType;
  readonly stretch: Stretch;
  readonly plans: readonly SegmentPlan[];
  readonly collisions: CollisionPlan;
  readonly touched: DateInterval;
  readonly mode: 'change' | 'correction';
  readonly live: readonly LiveSegment[];
}

async function previewOf(ctx: OperationContext, action: AbsenceChange['action'], prepared: Prepared): Promise<AbsencePreview> {
  const retroactive = prepared.touched.from < prepared.facts.today;
  const locks = await locksTouching(ctx, { timeline: ABSENCE_TIMELINE, subjectId: prepared.facts.relationshipId, interval: prepared.touched });
  const needsBackdate = locks.length > 0;
  return {
    action,
    relationshipId: prepared.facts.relationshipId,
    touched: prepared.touched,
    retroactive,
    locks,
    needsBackdate,
    allowed: !needsBackdate || ctx.can(BACKDATE),
    segments: prepared.plans,
    collisions: prepared.collisions.answers,
    evidenceOnly: prepared.collisions.evidenceOnly,
    token: previewToken({ action, relationshipId: prepared.facts.relationshipId, absence: prepared.absence, segmentIds: prepared.live.map(segment => segment.id), touched: prepared.touched }),
  };
}

/** Refuses a retroactive write without a current preview, and a write into a locked period without `backdate`. */
async function guardPast(ctx: OperationContext, action: AbsenceChange['action'], prepared: Prepared, token: string | null | undefined): Promise<void> {
  if (prepared.touched.from >= prepared.facts.today) return;
  if (!token) throw refuse('invalid_input', 'preview_required', ['previewToken']);
  const preview = await previewOf(ctx, action, prepared);
  if (preview.token !== token) throw refuse('version_conflict', 'preview_stale', ['previewToken']);
  if (preview.needsBackdate && !ctx.can(BACKDATE)) {
    throw new HuvelaError('no_permission', {
      i18nKey: 'huvela.time_off.absences.errors.backdate_required',
      params: { permission: BACKDATE },
      message: 'time-off: the write touches a locked period',
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Preparing each action

export async function prepareRecord(ctx: OperationContext, input: RecordAbsenceInput): Promise<Prepared> {
  const facts = await relationshipFacts(ctx, input.relationshipId);
  const stretch = stretchOf(input);
  const type = await resolveAbsenceType(ctx, { code: input.typeCode, legalEntityId: facts.legalEntityId, on: stretch.startsOn });
  if (!type.active) throw refuse('invalid_input', 'type_inactive', ['typeCode']);
  checkShape(stretch, type, facts);
  const live = await liveSegmentsOf(ctx, [facts.relationshipId]);
  const collisions = planCollisions({ stretch, type, live, entity: facts.entity, override: input.collision ?? null });
  const plans = await planSegments(ctx, { relationshipId: facts.relationshipId, legalEntity: facts.entity, type, stretch, employerPaidDaysUsed: input.employerPaidDaysUsed ?? 0 });
  let touched = intervalOf(stretch);
  for (const interruption of collisions.interruptions) touched = union(touched, { from: interruption.on, to: dayAfter(interruption.absence) });
  return { facts, absence: null, type, stretch, plans, collisions, touched, mode: 'change', live };
}

export async function prepareExisting(ctx: OperationContext, absence: AbsenceRow, next: Stretch, options: { typeCode?: string; mode: 'change' | 'correction' }): Promise<Prepared> {
  const facts = await relationshipFacts(ctx, absence.relationshipId);
  const type = await resolveAbsenceType(ctx, { code: options.typeCode ?? absence.typeCode, legalEntityId: absence.legalEntityId, on: next.startsOn });
  checkShape(next, type, facts);
  const live = await liveSegmentsOf(ctx, [absence.relationshipId], { except: absence.id });
  if (!absence.evidenceOnly) {
    const clash = live.find(segment => collides(next, segment));
    if (clash) throw refuse('domain_rule_violated', 'overlap', ['endsOn'], { startsOn: clash.absence.startsOn });
  }
  const plans = await planSegments(ctx, { relationshipId: absence.relationshipId, legalEntity: facts.entity, type, stretch: next, employerPaidDaysUsed: absence.employerPaidDaysUsed });
  const before = intervalOf(absence);
  const after = intervalOf(next);
  let touched: DateInterval;
  if (options.mode === 'correction') touched = union(before, after);
  else if (before.from !== after.from) touched = union(before, after);
  else {
    // Only the end moved: the dates between the two ends.
    const ends = [before.to, after.to];
    const from = ends.includes(null) ? (ends.find(end => end !== null) ?? before.from) : LocalDate.min(before.to!, after.to!);
    const to = ends.includes(null) ? null : LocalDate.max(before.to!, after.to!);
    touched = { from, to };
  }
  return { facts, absence, type, stretch: next, plans, collisions: { evidenceOnly: absence.evidenceOnly, interruptions: [], answers: [] }, touched, mode: options.mode, live };
}

export const stretchOfRow = (row: AbsenceRow): Stretch => ({ startsOn: row.startsOn, endsOn: row.endsOn, dayPart: row.dayPart, startTime: row.startTime, endTime: row.endTime });

function nextForChange(absence: AbsenceRow, input: ChangeAbsenceInput): Stretch {
  const current = stretchOfRow(absence);
  if (input.actualReturnOn) {
    const returned = LocalDate.parse(input.actualReturnOn);
    if (returned <= absence.startsOn) throw refuse('invalid_input', 'return_before_start', ['actualReturnOn']);
    return { ...current, endsOn: LocalDate.addDays(returned, -1) };
  }
  if (input.endsOn === undefined) return current;
  return { ...current, endsOn: input.endsOn === null ? null : LocalDate.parse(input.endsOn) };
}

function nextForInterrupt(absence: AbsenceRow, input: InterruptAbsenceInput): Stretch {
  const on = LocalDate.parse(input.on);
  if (on <= absence.startsOn) throw refuse('invalid_input', 'interrupt_after_start', ['on']);
  if (absence.endsOn !== null && on > absence.endsOn) throw refuse('invalid_input', 'interrupt_inside', ['on']);
  return { ...stretchOfRow(absence), endsOn: LocalDate.addDays(on, -1) };
}

function nextForCorrect(absence: AbsenceRow, input: CorrectAbsenceInput): Stretch {
  const current = stretchOfRow(absence);
  return {
    startsOn: input.startsOn ? LocalDate.parse(input.startsOn) : current.startsOn,
    endsOn: input.endsOn === undefined ? current.endsOn : (input.endsOn === null ? null : LocalDate.parse(input.endsOn)),
    dayPart: input.dayPart ?? current.dayPart,
    startTime: input.startTime === undefined ? current.startTime : input.startTime,
    endTime: input.endTime === undefined ? current.endTime : input.endTime,
  };
}

async function prepare(ctx: OperationContext, change: AbsenceChange): Promise<Prepared> {
  switch (change.action) {
    case 'record': return prepareRecord(ctx, change);
    case 'change': {
      const absence = await findAbsence(ctx, change.absenceId);
      return prepareExisting(ctx, absence, nextForChange(absence, change), { mode: 'change' });
    }
    case 'interrupt': {
      const absence = await findAbsence(ctx, change.absenceId);
      return prepareExisting(ctx, absence, nextForInterrupt(absence, change), { mode: 'change' });
    }
    case 'correct': {
      const absence = await findAbsence(ctx, change.absenceId);
      return prepareExisting(ctx, absence, nextForCorrect(absence, change), { mode: 'correction', ...(change.typeCode ? { typeCode: change.typeCode } : {}) });
    }
    case 'cancel': {
      const absence = await findAbsence(ctx, change.absenceId);
      const facts = await relationshipFacts(ctx, absence.relationshipId);
      const type = await resolveAbsenceType(ctx, { code: absence.typeCode, legalEntityId: absence.legalEntityId, on: absence.startsOn });
      const live = await liveSegmentsOf(ctx, [absence.relationshipId], { except: absence.id });
      return {
        facts,
        absence,
        type,
        stretch: stretchOfRow(absence),
        plans: [],
        collisions: { evidenceOnly: absence.evidenceOnly, interruptions: [], answers: [] },
        touched: intervalOf(absence),
        mode: absence.startsOn > facts.today ? 'change' : 'correction',
        live,
      };
    }
  }
}

/**
 * Refuses a write the viewer may not make, before anything about the relationship's other absences
 * is read: a refusal for overlap must not tell an outsider that an absence exists. The classes are
 * those of the absence's category and, when the write moves it to another type, of the new one.
 */
async function authorizeChange(ctx: OperationContext, change: AbsenceChange): Promise<void> {
  if (change.action === 'record') {
    const facts = await relationshipFacts(ctx, change.relationshipId);
    const type = await resolveAbsenceType(ctx, { code: change.typeCode, legalEntityId: facts.legalEntityId, on: LocalDate.parse(change.startsOn) });
    await authorizeAbout(ctx, { capability: MANAGE, personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId, category: type.attributes.category });
    return;
  }
  const absence = await findAbsence(ctx, change.absenceId);
  const about = { capability: MANAGE, personId: absence.personId, relationshipId: absence.relationshipId, legalEntityId: absence.legalEntityId };
  await authorizeAbout(ctx, { ...about, category: absence.category });
  if (change.action === 'correct' && change.typeCode && change.typeCode !== absence.typeCode) {
    const startsOn = change.startsOn ? LocalDate.parse(change.startsOn) : absence.startsOn;
    const type = await resolveAbsenceType(ctx, { code: change.typeCode, legalEntityId: absence.legalEntityId, on: startsOn });
    if (type.attributes.category !== absence.category) await authorizeAbout(ctx, { ...about, category: type.attributes.category });
  }
}

/**
 * What a write would do, without doing it: the dates it touches, the closed periods of every owner
 * it lands in, whether this viewer may proceed, the segments and the collisions, and the token the
 * write carries when its dates start before today.
 */
export const previewAbsenceChange = defineQuery('time-off.previewAbsenceChange', async (ctx, change: AbsenceChange): Promise<AbsencePreview> => {
  await authorizeChange(ctx, change);
  const prepared = await prepare(ctx, change);
  return previewOf(ctx, change.action, prepared);
});

// ---------------------------------------------------------------------------------------------
// Writing

export const subjectOf = (row: Pick<AbsenceRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: absenceKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

export const eventData = (row: AbsenceRow, touched: DateInterval) => ({
  absenceId: row.id,
  relationshipId: row.relationshipId,
  legalEntityId: row.legalEntityId,
  touchedFrom: touched.from,
  touchedTo: touched.to,
});

/** Ends a running absence the day before `on`, for a collision the pack resolves by interrupting it. */
async function interruptFor(ctx: CommandContext, interruption: Interruption, incomingId: Id, facts: RelationshipFacts, cause: string): Promise<void> {
  const running = await findAbsence(ctx, interruption.absence.id, { lock: true });
  const next: Stretch = { ...stretchOfRow(running), endsOn: LocalDate.addDays(interruption.on, -1) };
  const type = await resolveAbsenceType(ctx, { code: running.typeCode, legalEntityId: running.legalEntityId, on: running.startsOn });
  const plans = await planSegments(ctx, { relationshipId: running.relationshipId, legalEntity: facts.entity, type, stretch: next, employerPaidDaysUsed: running.employerPaidDaysUsed });
  const segments = await rewriteSegments(ctx, running, plans, { replaceAll: false, reason: cause });
  const updated = await updateAbsence(ctx, running, { endsOn: next.endsOn, interruptedBy: incomingId, interruptedOn: interruption.on, interruptionCause: cause });
  await recordAuditEvent(ctx, { action: 'time-off.absence.interrupted', subject: subjectOf(updated), reason: cause, changes: [{ table: timeOffAbsence, id: updated.id, fields: [timeOffAbsence.endsOn] }, ...segmentChanges(segments)] });
  await publish(ctx, absenceChanged, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, { from: interruption.on, to: dayAfter(running) }) });
}

/** Where a new absence came from, and its state, when the area writes it for itself (`./system-writes.ts`). */
export interface NewAbsenceOrigin {
  readonly id?: Id;
  readonly origin?: AbsenceOrigin;
  /** The record the origin names (a request, a Collective Absence, a gap classification). */
  readonly originRef?: Id | null;
  readonly state?: 'reported' | 'confirmed';
}

/**
 * Writes a new absence from a prepared record: interrupts what the pack says to interrupt, inserts
 * the absence and its segments, projects the Timeline, audits and publishes. Access and the
 * backdate rule are the caller's: `recordAbsence` for HR, `./system-writes.ts` for the area itself.
 */
export async function writeNewAbsence(ctx: CommandContext, prepared: Prepared, input: RecordAbsenceInput & NewAbsenceOrigin): Promise<AbsenceRow> {
  const { facts, type, stretch } = prepared;
  const id = input.id ?? newId();
  const cause = input.collision?.reason?.trim() || 'collision';
  for (const interruption of prepared.collisions.interruptions) await interruptFor(ctx, interruption, id, facts, cause);
  const [row] = await ctx.tx.insert(timeOffAbsence).values({
    id,
    organizationId: ctx.organization.id,
    personId: facts.personId,
    relationshipId: facts.relationshipId,
    legalEntityId: facts.legalEntityId,
    typeCode: type.code,
    typeSource: type.source,
    typePack: type.pack,
    category: type.attributes.category,
    ...shownFields({ code: type.code, category: type.attributes.category, managerVisibility: type.attributes.managerVisibility }),
    unit: type.attributes.unit,
    state: input.state ?? 'confirmed',
    origin: input.origin ?? 'hr',
    originRef: input.originRef ?? null,
    startsOn: stretch.startsOn,
    endsOn: stretch.endsOn,
    dayPart: stretch.dayPart,
    startTime: stretch.startTime,
    endTime: stretch.endTime,
    expectedEnd: input.expectedEnd ? LocalDate.parse(input.expectedEnd) : stretch.endsOn,
    expectedEndEstimated: input.expectedEndEstimated ?? false,
    evidenceOnly: prepared.collisions.evidenceOnly,
    employerPaidDaysUsed: input.employerPaidDaysUsed ?? 0,
    ...occurrenceColumns(input.occurrenceRef ?? null),
    packData: input.packData ?? {},
    note: input.note?.trim() || null,
    recordedAt: ctx.clock.now(),
    recordedBy: actorId(ctx),
  }).returning();
  if (!row) throw new Error('time-off: the absence row was not written');
  const segments = await rewriteSegments(ctx, row, prepared.plans, { replaceAll: true, reason: null });
  if (!row.evidenceOnly) await writeProjection(ctx, { relationshipId: row.relationshipId, interval: prepared.touched, mode: 'change', relationshipStart: facts.start });
  const referenced = row.occurrenceRefId === null ? [] : [{ table: timeOffAbsence, id: row.id, fields: [timeOffAbsence.occurrenceRefKind, timeOffAbsence.occurrenceRefId] }];
  await recordAuditEvent(ctx, { action: 'time-off.absence.recorded', subject: subjectOf(row), changes: [...referenced, ...segmentChanges(segments)] });
  await publish(ctx, absenceRecorded, { subject: { kind: absenceKind, id: row.id }, data: eventData(row, prepared.touched) });
  return row;
}

/**
 * Records an absence (HR): any type the Legal Entity offers, past, present or future, with the
 * pack's segments and treatment. A collision follows the pack's answer; a retroactive record
 * carries the preview's token; a record into a locked period needs `huvela.time_off.backdate`.
 */
export const recordAbsence = defineCommand('time-off.recordAbsence', async (ctx, input: RecordAbsenceInput): Promise<AbsenceResult> => {
  await authorizeChange(ctx, { action: 'record', ...input });
  await lockRelationship(ctx, input.relationshipId);
  const prepared = await prepareRecord(ctx, input);
  await guardPast(ctx, 'record', prepared, input.previewToken);
  return resultOf(await writeNewAbsence(ctx, prepared, input));
});

/** Whether a prepared change moves the absence's dates, day part or type (and so its segments and Timeline). */
export function stretchMoves(absence: AbsenceRow, prepared: Prepared): boolean {
  return absence.startsOn !== prepared.stretch.startsOn || absence.endsOn !== prepared.stretch.endsOn || absence.dayPart !== prepared.stretch.dayPart
    || absence.startTime !== prepared.stretch.startTime || absence.endTime !== prepared.stretch.endTime || absence.typeCode !== prepared.type.code;
}

/** Rewrites an existing absence's segments and Timeline after a prepared change. */
export async function applyExisting(ctx: CommandContext, prepared: Prepared, absence: AbsenceRow, changes: Partial<typeof timeOffAbsence.$inferInsert>, options: { reason: string | null }): Promise<{ readonly row: AbsenceRow; readonly segments: readonly Id[] }> {
  const stretchMoved = stretchMoves(absence, prepared);
  const segments = stretchMoved ? await rewriteSegments(ctx, absence, prepared.plans, { replaceAll: prepared.mode === 'correction', reason: options.reason }) : [];
  const updated = await updateAbsence(ctx, absence, {
    startsOn: prepared.stretch.startsOn,
    endsOn: prepared.stretch.endsOn,
    dayPart: prepared.stretch.dayPart,
    startTime: prepared.stretch.startTime,
    endTime: prepared.stretch.endTime,
    ...changes,
  });
  if (stretchMoved && !absence.evidenceOnly) {
    await writeProjection(ctx, { relationshipId: absence.relationshipId, interval: prepared.touched, mode: prepared.mode, reason: options.reason, relationshipStart: prepared.facts.start });
  }
  return { row: updated, segments };
}

async function openExisting(ctx: CommandContext, absenceId: Id): Promise<AbsenceRow> {
  const peek = await findAbsence(ctx, absenceId);
  await lockRelationship(ctx, peek.relationshipId);
  const absence = await findAbsence(ctx, absenceId, { lock: true });
  ctx.expectVersion(absence.version);
  if (absence.state === 'cancelled' || absence.state === 'dismissed') throw refuse('domain_rule_violated', 'absence_closed');
  return absence;
}

/**
 * Changes what happened to an absence: extends or shortens it, opens its end, records the expected
 * or the actual return. Changes of reality are Changes on the Timeline; a wrong record is
 * `correctAbsence`.
 */
export const changeAbsence = defineCommand('time-off.changeAbsence', async (ctx, input: ChangeAbsenceInput): Promise<AbsenceResult> => {
  await authorizeChange(ctx, { action: 'change', ...input });
  const absence = await openExisting(ctx, input.absenceId);
  const prepared = await prepareExisting(ctx, absence, nextForChange(absence, input), { mode: 'change' });
  // Only a write that moves the dates touches the Timeline: a reference or a note alone needs no preview.
  if (stretchMoves(absence, prepared)) await guardPast(ctx, 'change', prepared, input.previewToken);
  const changes: Partial<typeof timeOffAbsence.$inferInsert> = {};
  if (input.expectedEnd !== undefined) changes.expectedEnd = input.expectedEnd === null ? null : LocalDate.parse(input.expectedEnd);
  if (input.expectedEndEstimated !== undefined) changes.expectedEndEstimated = input.expectedEndEstimated;
  if (input.actualReturnOn) changes.actualReturnOn = LocalDate.parse(input.actualReturnOn);
  if (input.note !== undefined) changes.note = input.note?.trim() || null;
  if (input.occurrenceRef !== undefined) Object.assign(changes, occurrenceColumns(input.occurrenceRef));
  const { row: updated, segments } = await applyExisting(ctx, prepared, absence, changes, { reason: null });
  const fields = [timeOffAbsence.endsOn, timeOffAbsence.expectedEnd, timeOffAbsence.actualReturnOn, ...(input.occurrenceRef === undefined ? [] : [timeOffAbsence.occurrenceRefKind, timeOffAbsence.occurrenceRefId])];
  await recordAuditEvent(ctx, { action: 'time-off.absence.changed', subject: subjectOf(updated), changes: [{ table: timeOffAbsence, id: updated.id, fields }, ...segmentChanges(segments)] });
  await publish(ctx, absenceChanged, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, prepared.touched) });
  if (input.actualReturnOn) {
    await publish(ctx, absenceReturnRecorded, { subject: { kind: absenceKind, id: updated.id }, data: { ...eventData(updated, prepared.touched), returnedOn: LocalDate.parse(input.actualReturnOn) } });
  }
  return resultOf(updated);
});

/**
 * Interrupts an absence from a date: it ends the day before `on`, with the cause. The one operation
 * for a birth during vacation and for HR's override of a refused collision. Returning the unused
 * quantity to its lots is the entitlements group's.
 */
export const interruptAbsence = defineCommand('time-off.interruptAbsence', async (ctx, input: InterruptAbsenceInput): Promise<AbsenceResult> => {
  await authorizeChange(ctx, { action: 'interrupt', ...input });
  const absence = await openExisting(ctx, input.absenceId);
  const cause = input.cause.trim();
  if (!cause) throw refuse('invalid_input', 'cause_required', ['cause']);
  const prepared = await prepareExisting(ctx, absence, nextForInterrupt(absence, input), { mode: 'change' });
  await guardPast(ctx, 'interrupt', prepared, input.previewToken);
  const on = LocalDate.parse(input.on);
  const { row: updated, segments } = await applyExisting(ctx, prepared, absence, { interruptedOn: on, interruptionCause: cause }, { reason: input.reason?.trim() || cause });
  await recordAuditEvent(ctx, { action: 'time-off.absence.interrupted', subject: subjectOf(updated), reason: input.reason?.trim() || cause, changes: [{ table: timeOffAbsence, id: updated.id, fields: [timeOffAbsence.endsOn, timeOffAbsence.interruptedOn] }, ...segmentChanges(segments)] });
  await publish(ctx, absenceChanged, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, prepared.touched) });
  return resultOf(updated);
});

/**
 * Corrects an absence that was recorded wrongly: other dates, another day part or another type.
 * Every segment is replaced (the treatment asked again) and the Timeline gets Corrections over the
 * dates of both records, which raise Period Impacts where owners pinned them. A reason is required.
 */
export const correctAbsence = defineCommand('time-off.correctAbsence', async (ctx, input: CorrectAbsenceInput): Promise<AbsenceResult> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  await authorizeChange(ctx, { action: 'correct', ...input });
  const absence = await openExisting(ctx, input.absenceId);
  const prepared = await prepareExisting(ctx, absence, nextForCorrect(absence, input), { mode: 'correction', ...(input.typeCode ? { typeCode: input.typeCode } : {}) });
  await guardPast(ctx, 'correct', prepared, input.previewToken);
  return resultOf(await writeCorrection(ctx, prepared, absence, reason));
});

/**
 * Writes a prepared Correction: the type and its category, every segment replaced, the Timeline
 * corrected, audit and the event. A sickness corrected to a work accident is a recognised
 * occupational nexus: the day is recorded and `time-off.absence.nexusRecognised.v1` published once;
 * correcting it back clears the day. `extra` holds other columns written with it (an Occurrence
 * Reference). Access, the version and the backdate rule are the caller's (`correctAbsence`;
 * `./system-writes.ts`).
 */
export async function writeCorrection(ctx: CommandContext, prepared: Prepared, absence: AbsenceRow, reason: string, extra: Partial<typeof timeOffAbsence.$inferInsert> = {}): Promise<AbsenceRow> {
  const { type } = prepared;
  const category = type.attributes.category;
  const recognised = absence.category === 'sickness' && category === 'work_accident';
  const withdrawn = absence.nexusRecognisedOn !== null && category !== 'work_accident';
  const { row: updated, segments } = await applyExisting(ctx, prepared, absence, {
    typeCode: type.code,
    typeSource: type.source,
    typePack: type.pack,
    category,
    ...shownFields({ code: type.code, category, managerVisibility: type.attributes.managerVisibility }),
    unit: type.attributes.unit,
    ...(recognised ? { nexusRecognisedOn: prepared.facts.today } : withdrawn ? { nexusRecognisedOn: null } : {}),
    ...extra,
  }, { reason });
  const fields = [
    timeOffAbsence.startsOn,
    timeOffAbsence.endsOn,
    timeOffAbsence.typeCode,
    ...(recognised || withdrawn ? [timeOffAbsence.nexusRecognisedOn] : []),
    ...('occurrenceRefId' in extra ? [timeOffAbsence.occurrenceRefKind, timeOffAbsence.occurrenceRefId] : []),
  ];
  await recordAuditEvent(ctx, { action: 'time-off.absence.corrected', subject: subjectOf(updated), reason, changes: [{ table: timeOffAbsence, id: updated.id, fields }, ...segmentChanges(segments)] });
  await publish(ctx, absenceCorrected, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, prepared.touched) });
  if (recognised) {
    await publish(ctx, absenceNexusRecognised, {
      subject: { kind: absenceKind, id: updated.id },
      data: { absenceId: updated.id, relationshipId: updated.relationshipId, legalEntityId: updated.legalEntityId, recognisedOn: prepared.facts.today, occurrenceRef: occurrenceRefOf(updated) },
    });
  }
  return updated;
}

/**
 * Cancels an absence: it never happened (or will not). Its segments stay as history; the Timeline
 * gives its dates back, by a Change while it has not started and by a Correction once it has. A
 * reason is required.
 */
export const cancelAbsence = defineCommand('time-off.cancelAbsence', async (ctx, input: CancelAbsenceInput): Promise<AbsenceResult> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  await authorizeChange(ctx, { action: 'cancel', ...input });
  const absence = await openExisting(ctx, input.absenceId);
  const prepared = await prepare(ctx, { action: 'cancel', ...input });
  await guardPast(ctx, 'cancel', prepared, input.previewToken);
  const updated = await updateAbsence(ctx, absence, { state: 'cancelled', cancelReason: reason });
  if (absence.category === 'compensatory') await compensatoryBank()?.release(ctx, { sourceRef: absence.id });
  if (!absence.evidenceOnly) {
    await writeProjection(ctx, { relationshipId: absence.relationshipId, interval: prepared.touched, mode: prepared.mode, reason, relationshipStart: prepared.facts.start });
  }
  await recordAuditEvent(ctx, { action: 'time-off.absence.cancelled', subject: subjectOf(updated), reason, changes: [{ table: timeOffAbsence, id: updated.id, fields: [{ column: timeOffAbsence.state, from: absence.state, to: 'cancelled' }] }] });
  await publish(ctx, absenceCancelled, { subject: { kind: absenceKind, id: updated.id }, data: eventData(updated, prepared.touched) });
  return resultOf(updated);
});
