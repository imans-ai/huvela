import { and, desc, eq, gte, isNull, lte } from 'drizzle-orm';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { type Refusal, devices, identify, requireDeviceCapability, setPin } from '../../../kernel/devices';
import { HuvelaError } from '../../../kernel/errors';
import { type Command, type CommandContext, type CommandOptions, type Context, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Duration } from '../../../kernel/quantities';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { Instant } from '../../../kernel/time';
import { relationshipsOf, traits } from '../../people';
import { appendRecord } from '../journal/append';
import { journalEntryKind } from '../journal/kinds';
import { type PunchResult, type RecordPunchInput, journalPunch, receiptOf } from '../journal/punch';
import { receiptsFor } from '../journal/reads';
import { timeclockJournal } from '../journal/schema';
import type { ReceiptView } from '../journal/views';
import { recorderKind } from './kinds';
import { builtinRecorderFor, findRecorder } from './recorders';
import { timeclockKioskBinding } from './schema';

export const KIOSK_PUNCH = 'timeclock.punch';

export interface KioskCredentials {
  readonly code: string;
  readonly pin: string;
}

const rule = (code: 'invalid_input' | 'no_access' | 'domain_rule_violated' | 'not_found', name: string) => new HuvelaError(code, {
  i18nKey: `huvela.timeclock.kiosk.errors.${name}`,
  details: { rule: name },
});

/** Every call must prove the worker again; never persist a PIN or replay a previous worker's view. */
export function withoutReplay<I, O>(command: Command<I, O>): Command<I, O> {
  const run = (ctx: Context, input: I, options: CommandOptions = {}) => options.idempotencyKey !== undefined || options.expectedVersion !== undefined
    ? Promise.reject(rule('invalid_input', 'unsupported_headers'))
    : command(ctx, input);
  return Object.assign(run, { operation: command.operation, kind: command.kind });
}

const bindingOf = (ctx: CommandContext, deviceId: Id) => ctx.tx.select().from(timeclockKioskBinding)
  .where(and(eq(timeclockKioskBinding.organizationId, ctx.organization.id), eq(timeclockKioskBinding.deviceId, deviceId))).for('update');

/** Bind an already enrolled Device to the built-in Recorder serving its Establishment. */
export const bindKiosk = defineCommand('timeclock.bindKiosk', async (ctx, input: { deviceId: Id }): Promise<{ deviceId: Id; recorderId: Id }> => {
  if (!ctx.can('huvela.timeclock.manage')) throw new HuvelaError('no_permission');
  const device = (await devices(ctx, { kind: 'kiosk' })).items.find(item => item.id === input.deviceId && item.capabilities.some(cap => cap.code === KIOSK_PUNCH));
  if (!device) throw rule('not_found', 'kiosk_not_found');
  const place = await getEstablishment(ctx, { id: device.establishmentId });
  const entity = await getLegalEntity(ctx, { id: device.legalEntityId });
  const on = Instant.inZone(ctx.clock.now(), place.attributes?.timeZone ?? entity.timeZone).date;
  const [existing] = await bindingOf(ctx, device.id);
  const recorderId = existing?.recorderId ?? (await builtinRecorderFor(ctx, { legalEntityId: device.legalEntityId, establishmentId: device.establishmentId, on })).id;
  const [created] = existing
    ? []
    : await ctx.tx.insert(timeclockKioskBinding).values({
        organizationId: ctx.organization.id, deviceId: device.id, recorderId,
      }).onConflictDoNothing().returning();
  const binding = created ?? existing ?? (await bindingOf(ctx, device.id))[0]!;
  // Catch a revocation whose dispatcher ran before the new binding was visible.
  const current = (await devices(ctx, { kind: 'kiosk', establishmentId: device.establishmentId, includeRevoked: true })).items.find(item => item.id === device.id);
  if (current?.revokedAt) await journalKioskRevocation(ctx, { deviceId: current.id, revokedAt: current.revokedAt });
  await recordAuditEvent(ctx, {
    action: 'timeclock.kiosk.bound',
    subject: { kind: recorderKind, id: binding.recorderId, legalEntityId: device.legalEntityId },
    changes: created ? [{ table: timeclockKioskBinding, id: binding.id, fields: [timeclockKioskBinding.deviceId, timeclockKioskBinding.recorderId] }] : [],
  });
  return { deviceId: device.id, recorderId: binding.recorderId };
});

/** Dispatcher retries are safe; the binding marks the one append in the same transaction. */
export async function journalKioskRevocation(ctx: CommandContext, input: { deviceId: Id; revokedAt: Instant }): Promise<void> {
  const [binding] = await bindingOf(ctx, input.deviceId);
  if (!binding || binding.revocationJournalId !== null) return;
  const recorder = await findRecorder(ctx, binding.recorderId);
  const event = await appendRecord(ctx, {
    recorderId: recorder.id, kind: 'sensitive_event', recordedAt: ctx.clock.now(),
    payload: { deviceId: input.deviceId, legalEntityId: recorder.legalEntityId, payload: { event: 'device_revoked', revokedAt: input.revokedAt } },
  });
  await ctx.tx.update(timeclockKioskBinding).set({ revocationJournalId: event.id })
    .where(and(eq(timeclockKioskBinding.organizationId, ctx.organization.id), eq(timeclockKioskBinding.id, binding.id)));
  await recordAuditEvent(ctx, {
    action: 'timeclock.kiosk.revoked',
    subject: { kind: journalEntryKind, id: event.id, legalEntityId: recorder.legalEntityId },
    changes: [
      { table: timeclockJournal, id: event.id, fields: [timeclockJournal.sequence, timeclockJournal.deviceId] },
      { table: timeclockKioskBinding, id: binding.id, fields: [timeclockKioskBinding.revocationJournalId] },
    ],
  });
}

export async function boundKiosk(ctx: CommandContext) {
  const principal = await requireDeviceCapability(ctx, KIOSK_PUNCH);
  const [binding] = await bindingOf(ctx, principal.deviceId);
  if (!binding) throw rule('domain_rule_violated', 'kiosk_not_bound');
  return { ...principal, recorderId: binding.recorderId };
}

export const setKioskPin = withoutReplay(defineCommand('timeclock.setKioskPin', async (ctx, input: KioskCredentials & { oneTimeCode: string }) => {
  await boundKiosk(ctx);
  const result = await setPin(ctx, input);
  return result.outcome === 'refused' ? result : { outcome: 'identified' as const };
}));

export async function kioskWorker(ctx: CommandContext, input: KioskCredentials) {
  const kiosk = await boundKiosk(ctx);
  const result = await identify(ctx, { code: input.code, pin: input.pin });
  if (result.outcome === 'refused') return result;
  return { ...result, kiosk };
}

export const punchAtKiosk = withoutReplay(defineCommand('timeclock.punchAtKiosk', async (ctx, input: KioskCredentials & Omit<RecordPunchInput, 'collector' | 'relationshipId'>): Promise<({ outcome: 'punched' } & PunchResult) | Refusal> => {
  const key = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';
  if (!key || key.length < 8 || key.length > 100) throw rule('invalid_input', 'invalid_tap_key');
  const worker = await kioskWorker(ctx, input);
  if (worker.outcome === 'refused') return worker;
  const { kiosk, personId, relationshipId } = worker;
  const relationship = (await relationshipsOf(ctx, { personId })).find(item => item.id === relationshipId && item.legalEntityId === kiosk.legalEntityId && item.recordState === 'confirmed');
  if (!relationship) throw rule('no_access', 'relationship_unavailable');
  const [earlier] = await ctx.tx.select().from(timeclockJournal).where(and(
    eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.personId, personId), eq(timeclockJournal.idempotencyKey, key),
  ));
  if (earlier && (earlier.deviceId !== kiosk.deviceId || earlier.relationshipId !== relationshipId)) throw rule('invalid_input', 'invalid_tap_key');
  const now = ctx.clock.now();
  if (!earlier) {
    const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
    const date = Instant.inZone(now, entity.timeZone).date;
    if (!(await traits(ctx, { relationshipId, date })).tracksTime) throw rule('domain_rule_violated', 'relationship_unavailable');
  }
  const row = earlier ?? await journalPunch(ctx, {
    personId, relationship, kiosk, punchedAt: now, recordedAt: now, collector: 'kiosk', idempotencyKey: key,
    declaredDirection: input.declaredDirection ?? null, position: input.position ?? null,
    deviceClock: input.deviceClock ?? null, deviceZone: input.deviceZone ?? null,
  });
  await recordAuditEvent(ctx, {
    action: earlier ? 'timeclock.punch.retried' : 'timeclock.punch.recorded',
    subject: { kind: journalEntryKind, id: row.id, legalEntityId: relationship.legalEntityId, personId, employmentRelationshipId: relationshipId },
    changes: earlier ? [] : [{ table: timeclockJournal, id: row.id, fields: [timeclockJournal.sequence, timeclockJournal.collector, timeclockJournal.deviceId] }],
  });
  return { outcome: 'punched', receipt: await receiptOf(ctx, row), replayed: earlier !== undefined, alerts: [], serverNow: ctx.clock.now() };
}));

/** A command because each request presents the PIN again and records an identification attempt. */
export const kioskLastMarks = withoutReplay(defineCommand('timeclock.kioskLastMarks', async (ctx, input: KioskCredentials): Promise<{ outcome: 'identified'; marks: readonly ReceiptView[] } | Refusal> => {
  const worker = await kioskWorker(ctx, input);
  if (worker.outcome === 'refused') return worker;
  const now = ctx.clock.now();
  const from = Instant.minus(now, Duration.hours(48));
  const rows = await ctx.tx.select().from(timeclockJournal).where(and(
    eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.personId, worker.personId),
    eq(timeclockJournal.relationshipId, worker.relationshipId), eq(timeclockJournal.legalEntityId, worker.kiosk.legalEntityId),
    eq(timeclockJournal.kind, 'punch'), isNull(timeclockJournal.disposedAt), gte(timeclockJournal.punchedAt, from), lte(timeclockJournal.punchedAt, now),
  )).orderBy(desc(timeclockJournal.punchedAt), desc(timeclockJournal.sequence));
  if (rows.length) await writeAccessLog(ctx, {
    allowedBy: { rule: 'timeclock.kiosk_pin' }, access: 'read', dataClasses: ['time'],
    subjects: { kind: journalEntryKind, ids: rows.map(row => row.id), personIds: [worker.personId], query: { relationshipId: worker.relationshipId } },
  });
  return { outcome: 'identified', marks: await receiptsFor(ctx, rows) };
}));
