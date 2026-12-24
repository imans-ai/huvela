/**
 * The punch (ADR 0041): `recordPunch`, the worker's own mark from a Host session, in the browser or
 * on a phone.
 *
 * It succeeds for any confirmed, non-cancelled relationship of the signed-in person that tracks
 * time, whatever the schedule, place, device, leave or dates say: a status oddity is the annotation
 * `status_not_active`, never a refusal. What it refuses is identification, not business: no linked
 * person, a relationship that is not theirs, cancelled or not tracking time. Nobody punches for
 * someone else. A retry with the same idempotency key returns the first punch; two distinct taps are
 * two punches and the second is annotated `probable_duplicate` (nothing is disregarded here).
 *
 * In one transaction: the legal zone of the relationship at that instant (the Arrangement's
 * override registered by `worktime`, else the employment context's zone), the built-in Recorder of
 * the pack's scope, the Punch Policy and what it captures, the journal append with both chains,
 * Capture Evidence apart, the report to the `periods` stream `timeclock.punch`, the outbox event and
 * the audit event. The response carries the receipt and the alerts registered sources compute.
 */
import { and, desc, eq } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { reportWrite } from '../../../kernel/periods';
import { employmentContext, getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate, type TimeZone } from '../../../kernel/time';
import { type PersonRelationship, relationshipsOf, status, traits } from '../../people';
import { captureForPunch, storeEvidence } from '../capture/evidence';
import type { Position } from '../capture/domain/policy';
import { currentPunchPolicy } from '../capture/policies';
import { builtinRecorderFor } from '../recorders/recorders';
import { timeclockRecorder } from '../recorders/schema';
import { appendRecord, type JournalRow, sequenceState, suspendSequence } from './append';
import { annotate } from './domain/annotations';
import { type PunchCandidate, choosePunchingRelationship } from './domain/relationship';
import { punchRecorded, punchStream } from './events';
import { journalEntryKind } from './kinds';
import { type PunchAlert, punchAlertSources, punchZoneSources } from './ports';
import { type Collector, type Direction, timeclockJournal } from './schema';
import { type ReceiptView, receiptsOf } from './views';

const ERRORS = 'huvela.timeclock.journal.errors';

function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: string | null = null): HuvelaError {
  const i18nKey = `${ERRORS}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    message: `timeclock punch: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

export interface RecordPunchInput {
  /** Which of the person's relationships punches; may be left out when only one tracks time today. */
  readonly relationshipId?: Id;
  readonly collector: Extract<Collector, 'web' | 'mobile'>;
  /** One key per tap: a retry with the same key returns the first punch. */
  readonly idempotencyKey: string;
  readonly declaredDirection?: Direction | null;
  /** Only when the Establishment's policy asks and the worker allowed it; refusing never prevents a punch. */
  readonly position?: Position | null;
  /** The device's own clock and zone, for the `clock_skew` and zone annotations only. */
  readonly deviceClock?: Instant | null;
  readonly deviceZone?: TimeZone | null;
}

export interface PunchResult {
  readonly receipt: ReceiptView;
  readonly alerts: readonly PunchAlert[];
  /** `true` when this was a retry of a punch already recorded. */
  readonly replayed: boolean;
  /** The server's clock when it answered: the screen shows it as the time recorded. */
  readonly serverNow: Instant;
}

/** The relationship that punches: the one named, or the only one tracking time today (a pure choice, `domain/relationship.ts`). */
async function punchingRelationship(ctx: OperationContext, personId: Id, wanted: Id | undefined): Promise<PersonRelationship> {
  const all = await relationshipsOf(ctx, { personId });
  const now = ctx.clock.now();
  const candidates: PunchCandidate[] = [];
  for (const item of all) {
    let inForceToday = false;
    let tracksTime = false;
    if (item.recordState === 'confirmed') {
      const date = Instant.inZone(now, (await getLegalEntity(ctx, { id: item.legalEntityId })).timeZone).date;
      inForceToday = item.start <= date && (item.end === null || item.end >= date);
      tracksTime = inForceToday && (await traits(ctx, { relationshipId: item.id, date })).tracksTime;
    }
    candidates.push({ id: item.id, recordState: item.recordState, inForceToday, tracksTime });
  }
  const choice = choosePunchingRelationship(candidates, wanted);
  if ('refused' in choice) {
    throw refuse(choice.refused === 'not_your_relationship' ? 'no_access' : 'invalid_input', choice.refused, 'relationshipId');
  }
  return all.find(item => item.id === choice.chosen.id)!;
}

/** The legal zone of a relationship at an instant, and the place the employment context gives. */
export async function legalPlace(ctx: OperationContext, input: { relationshipId: Id; legalEntityId: Id; at: Instant }): Promise<{
  zone: TimeZone;
  date: LocalDate;
  establishmentId: Id | null;
  inForce: boolean;
}> {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const firstDate = Instant.inZone(input.at, entity.timeZone).date;
  let zone = entity.timeZone;
  let establishmentId: Id | null = null;
  let inForce = true;
  try {
    const context = await employmentContext(ctx, { relationshipId: input.relationshipId, date: firstDate });
    zone = context.timeZone.zone;
    establishmentId = context.establishment === 'unknown' ? null : context.establishment.id;
  }
  catch (error) {
    // A punch outside the relationship's dates is still recorded, in the Legal Entity's zone.
    if (!HuvelaError.is(error, 'domain_rule_violated') && !HuvelaError.is(error, 'not_found')) throw error;
    inForce = false;
  }
  for (const source of punchZoneSources()) {
    const override = await source(ctx, { relationshipId: input.relationshipId, date: firstDate });
    if (override !== null) {
      zone = override;
      break;
    }
  }
  return { zone, date: Instant.inZone(input.at, zone).date, establishmentId, inForce };
}

async function previousPunchAt(ctx: OperationContext, relationshipId: Id): Promise<Instant | null> {
  const [row] = await ctx.tx.select({ punchedAt: timeclockJournal.punchedAt }).from(timeclockJournal)
    .where(and(
      eq(timeclockJournal.organizationId, ctx.organization.id),
      eq(timeclockJournal.relationshipId, relationshipId),
      eq(timeclockJournal.kind, 'punch'),
    ))
    .orderBy(desc(timeclockJournal.punchedAt))
    .limit(1);
  return row?.punchedAt ?? null;
}

export async function receiptOf(ctx: OperationContext, row: JournalRow): Promise<ReceiptView> {
  const [recorder] = await ctx.tx.select().from(timeclockRecorder)
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, row.recorderId)));
  const recorders = new Map<Id, typeof timeclockRecorder.$inferSelect>();
  if (recorder) recorders.set(recorder.id, recorder);
  const [receipt] = await receiptsOf(ctx, { rows: [row], recorders });
  if (!receipt) throw new TypeError('timeclock: a punch row without its receipt');
  return receipt;
}

async function alertsFor(ctx: OperationContext, input: { relationshipId: Id; punchedAt: Instant; localDate: LocalDate }): Promise<PunchAlert[]> {
  const alerts: PunchAlert[] = [];
  for (const source of punchAlertSources()) {
    try {
      alerts.push(...await source(ctx, input));
    }
    catch {
      // An alert is information: a failing source never fails or delays the punch.
    }
  }
  return alerts;
}

/** What one journalled punch needs, for the self punch and the demo backfill alike. */
export interface PunchFacts {
  readonly personId: Id;
  readonly relationship: PersonRelationship;
  readonly punchedAt: Instant;
  readonly recordedAt: Instant;
  readonly collector: Collector;
  readonly idempotencyKey: string | null;
  readonly declaredDirection: Direction | null;
  readonly position: Position | null;
  readonly deviceClock: Instant | null;
  readonly deviceZone: TimeZone | null;
  readonly kiosk?: { readonly deviceId: Id; readonly recorderId: Id; readonly establishmentId: Id };
}

/**
 * Journals one punch of an identified worker, with everything the punch transaction does but the
 * audit event, which the calling command records. Internal to the area.
 */
export async function journalPunch(ctx: CommandContext, facts: PunchFacts): Promise<JournalRow> {
  const relationship = facts.relationship;
  const place = await legalPlace(ctx, { relationshipId: relationship.id, legalEntityId: relationship.legalEntityId, at: facts.punchedAt });
  const local = Instant.inZone(facts.punchedAt, place.zone);
  const state = place.inForce ? (await status(ctx, { relationshipId: relationship.id, date: local.date })).state : 'ended';
  const establishmentId = facts.kiosk?.establishmentId ?? place.establishmentId;
  const placeScope = { legalEntityId: relationship.legalEntityId, establishmentId, on: local.date };
  const primary = facts.kiosk?.recorderId ?? (await builtinRecorderFor(ctx, placeScope)).id;
  const sequence = await sequenceState(ctx, primary);
  if (sequence.gap) await suspendSequence(ctx, sequence.recorder);
  const recorderId = sequence.gap || sequence.recorder.state === 'suspended'
    ? (await builtinRecorderFor(ctx, { ...placeScope, contingencyFor: primary })).id
    : primary;
  const policy = await currentPunchPolicy(ctx, { establishmentId });
  const capture = captureForPunch(ctx, { policy, position: facts.position });
  const annotations = annotate({
    punchedAt: facts.punchedAt,
    recordedAt: facts.recordedAt,
    previousPunchAt: await previousPunchAt(ctx, relationship.id),
    relationshipState: state,
    deviceClock: facts.deviceClock,
    deviceZoneDiffers: facts.deviceZone !== null && facts.deviceZone !== place.zone,
    zone: capture.place.zone,
  });
  const row = await appendRecord(ctx, {
    recorderId,
    kind: 'punch',
    recordedAt: facts.recordedAt,
    payload: {
      punchedAt: facts.punchedAt,
      timeZone: place.zone,
      offsetSeconds: local.offsetSeconds,
      localDate: local.date,
      localTime: local.time,
      collector: facts.collector,
      transport: 'direct',
      online: true,
      identification: facts.kiosk ? 'pin' : 'session',
      deviceId: facts.kiosk?.deviceId ?? null,
      idempotencyKey: facts.idempotencyKey,
      declaredDirection: facts.declaredDirection,
      workerScheme: relationship.registrationNumber === null ? null : 'registration_number',
      workerValue: relationship.registrationNumber,
      personId: facts.personId,
      relationshipId: relationship.id,
      legalEntityId: relationship.legalEntityId,
      annotations,
      evidenceCommitment: capture.evidence?.commitment ?? null,
      punchPolicyVersionId: policy.id,
      payload: capture.distanceBand === null ? null : { zone: capture.place.zone, distanceBand: capture.distanceBand },
    },
  });
  await storeEvidence(ctx, {
    decision: capture,
    journalId: row.id,
    personId: facts.personId,
    relationshipId: relationship.id,
    legalEntityId: relationship.legalEntityId,
    punchDate: local.date,
    retentionMonths: policy.evidenceRetentionMonths,
  });
  await reportWrite(ctx, {
    stream: punchStream.name,
    subjectId: relationship.id,
    from: local.date,
    to: LocalDate.addDays(local.date, 1),
    cause: { kind: 'punch', id: row.id },
  });
  await publish(ctx, punchRecorded, {
    subject: { kind: journalEntryKind, id: row.id },
    legalEntityId: relationship.legalEntityId,
    occurredAt: facts.punchedAt,
    data: { journalId: row.id, recorderId, relationshipId: relationship.id, localDate: local.date },
  });
  return row;
}

/** The signed-in worker punches: browser or phone, two taps, the receipt at once. */
export const recordPunch = defineCommand('timeclock.recordPunch', async (ctx, input: RecordPunchInput): Promise<PunchResult> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
  const key = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';
  if (key.length < 8 || key.length > 100) throw refuse('invalid_input', 'idempotency_key_required', 'idempotencyKey');

  const [earlier] = await ctx.tx.select().from(timeclockJournal)
    .where(and(eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.personId, personId), eq(timeclockJournal.idempotencyKey, key)));
  if (earlier) {
    await recordAuditEvent(ctx, {
      action: 'timeclock.punch.retried',
      subject: { kind: journalEntryKind, id: earlier.id, legalEntityId: earlier.legalEntityId, personId, ...(earlier.relationshipId ? { employmentRelationshipId: earlier.relationshipId } : {}) },
    });
    return { receipt: await receiptOf(ctx, earlier), alerts: [], replayed: true, serverNow: ctx.clock.now() };
  }

  const relationship = await punchingRelationship(ctx, personId, input.relationshipId);
  const now = ctx.clock.now();
  const date = Instant.inZone(now, (await getLegalEntity(ctx, { id: relationship.legalEntityId })).timeZone).date;
  if (!(await traits(ctx, { relationshipId: relationship.id, date })).tracksTime) throw refuse('domain_rule_violated', 'not_tracked', 'relationshipId');
  await authorize(ctx, {
    capability: 'huvela.timeclock.punch',
    subject: { personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId },
    classes: ['time'],
    selfOnly: true,
  });

  const row = await journalPunch(ctx, {
    personId,
    relationship,
    punchedAt: now,
    recordedAt: now,
    collector: input.collector,
    idempotencyKey: key,
    declaredDirection: input.declaredDirection ?? null,
    position: input.position ?? null,
    deviceClock: input.deviceClock ?? null,
    deviceZone: input.deviceZone ?? null,
  });
  await recordAuditEvent(ctx, {
    action: 'timeclock.punch.recorded',
    subject: { kind: journalEntryKind, id: row.id, legalEntityId: relationship.legalEntityId, personId, employmentRelationshipId: relationship.id },
    changes: [{ table: timeclockJournal, id: row.id, fields: [timeclockJournal.sequence, timeclockJournal.collector] }],
  });
  return {
    receipt: await receiptOf(ctx, row),
    alerts: await alertsFor(ctx, { relationshipId: relationship.id, punchedAt: now, localDate: row.localDate! }),
    replayed: false,
    serverNow: ctx.clock.now(),
  };
});
