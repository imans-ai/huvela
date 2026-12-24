/**
 * The Worker PIN and the identification ceremony (ADR 0173).
 *
 * - HR, in person: `issuePinCode` hands a worker a one-time code; `resetPin` clears a worker's PIN,
 *   lifts every lock and hands a new code. `pinStatus` and `searchPinPeople` serve the page. Each is
 *   about one Person and needs a Grant of `huvela.devices.manage` covering them.
 * - At a kiosk (the device principal only, of a kiosk enrolled with a capability that identifies a
 *   worker): `setPin` sets the PIN from the code, `identify` names the worker from their identifier
 *   (a Registration Number, typed or scanned from a badge) and PIN.
 *
 * Both kiosk operations record every attempt and answer a refusal as a value, never a silent one:
 * the reason, how many tries are left or until when it is locked, and what else the worker can do
 * (`domain/limits.ts`). What the kiosk then does (a punch, an Acceptance) belongs to the caller;
 * `devices` proves only that this person presented the PIN at this Device. The PIN and the code are
 * never a Host password, and never exported, logged or written to an audit event.
 */
import { and, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { authorize } from '../access';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery, defineTransactionState } from '../http';
import { type Id, defineSubjectKind } from '../ids';
import { people } from '../people-port';
import { Duration } from '../quantities';
import { timeZoneFor } from '../structure';
import { Instant, type LocalDate, TimeZone, today } from '../time';
import { deviceCapability } from './capabilities';
import { DEVICES_MANAGE, type DevicePrincipal, devicePrincipal, deviceKind, withoutReplay } from './devices';
import { type AttemptOutcome, type AttemptRecord, type Fallback, type Gate, gate, lookback } from './domain/limits';
import { CODE_VALIDITY_DAYS, type PinProblem, formatCode, looksLikePin, normaliseCode, normaliseIdentifier, pinProblem } from './domain/pin';
import { workerDirectory } from './ports';
import { devicesAttempt, devicesPin } from './schema';
import { newCode, slowHash, slowHashMatches } from './secrets';

export const workerPinKind = defineSubjectKind('worker_pin');

/** How long attempts are kept. */
const ATTEMPTS_KEPT = Duration.hours(30 * 24);

type PinRow = typeof devicesPin.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

/** Where a worker's PIN stands. */
export const PIN_STATES = ['none', 'code_issued', 'code_expired', 'active'] as const;
export type PinState = (typeof PIN_STATES)[number];

export interface PinStatusView {
  readonly personId: Id;
  /** The everyday name. */
  readonly name: string | null;
  readonly state: PinState;
  readonly codeIssuedAt: Instant | null;
  readonly codeExpiresAt: Instant | null;
  readonly pinSetAt: Instant | null;
  /** For `If-Match`; `0` before HR ever issued a code. */
  readonly version: number;
}

/** What HR hands over in person: the one-time code, shown this once. */
export interface IssuedPinCode {
  /** Two groups of four digits, as it is read out. */
  readonly code: string;
  readonly expiresAt: Instant;
  readonly status: PinStatusView;
}

/** Why a kiosk refused; each has copy at `huvela.devices.refusals.<reason>`. */
export const REFUSAL_REASONS = ['not_recognised', 'pin_not_set', 'set_pin', 'no_code', 'locked', 'device_busy'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** A kiosk's refusal, never silent: why, how many tries remain or until when, and what else to do. */
export interface Refusal {
  readonly outcome: 'refused';
  readonly reason: RefusalReason;
  readonly i18nKey: string;
  /** Failures left before a lock; `null` when the worker is not known or it does not apply. */
  readonly attemptsLeft: number | null;
  /** When a lock ends. */
  readonly until: Instant | null;
  readonly fallback: readonly Fallback[];
}

/** A worker identified at a kiosk: this Person presented their PIN at this Device. */
export interface Identified {
  readonly outcome: 'identified';
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly deviceId: Id;
  /** The capabilities the Device holds, for the caller to offer. */
  readonly capabilities: readonly string[];
  readonly at: Instant;
}

export type Identification = Identified | Refusal;

// ---------------------------------------------------------------------------------------------
// Shared helpers

function refuseInput(rule: PinProblem | 'identifier_required', field: string): HuvelaError {
  const i18nKey = `huvela.devices.errors.${rule}`;
  return new HuvelaError('invalid_input', { i18nKey, message: `devices: ${rule}`, details: { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } });
}

function stateOf(row: PinRow | undefined, now: Instant): PinState {
  if (!row) return 'none';
  if (row.pinHash !== null) return 'active';
  if (row.codeHash !== null && row.codeExpiresAt !== null) return Instant.isAfter(row.codeExpiresAt, now) ? 'code_issued' : 'code_expired';
  return 'none';
}

async function pinRow(ctx: OperationContext, personId: Id, lock: boolean): Promise<PinRow | undefined> {
  const query = ctx.tx.select().from(devicesPin).where(and(eq(devicesPin.organizationId, ctx.organization.id), eq(devicesPin.personId, personId)));
  const [row] = await (lock ? query.for('update') : query);
  return row;
}

function statusOf(personId: Id, name: string | null, row: PinRow | undefined, now: Instant): PinStatusView {
  return {
    personId,
    name,
    state: stateOf(row, now),
    codeIssuedAt: row?.codeHash ? row.codeIssuedAt : null,
    codeExpiresAt: row?.codeHash ? row.codeExpiresAt : null,
    pinSetAt: row?.pinHash ? row.pinSetAt : null,
    version: row?.version ?? 0,
  };
}

const utcToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/**
 * Refuses unless a Grant of `huvela.devices.manage` covers the Person through one of their
 * relationships in force (or the Person alone, when they hold none today). Answers their name.
 */
async function coverPerson(ctx: OperationContext, personId: Id): Promise<string> {
  const names = await people(ctx).displayNames(ctx, { personIds: [personId], purpose: 'everyday' });
  const name = names.get(personId);
  if (name === undefined) throw new HuvelaError('not_found', { params: { subject: 'person' }, message: 'devices: no such Person' });
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: utcToday(ctx) });
  const subjects = relationships.length > 0
    ? relationships.map(item => ({ personId, relationshipId: item.relationshipId, legalEntityId: item.legalEntityId }))
    : [{ personId }];
  let refusal: unknown = null;
  for (const subject of subjects) {
    try {
      await authorize(ctx, { capability: DEVICES_MANAGE, subject, classes: ['directory'] });
      return name;
    }
    catch (error) {
      if (!HuvelaError.is(error, 'no_access')) throw error;
      refusal = error;
    }
  }
  throw refusal;
}

// ---------------------------------------------------------------------------------------------
// HR, in person

async function handOverCode(ctx: CommandContext, personId: Id, row: PinRow | undefined, reset: boolean): Promise<{ code: string; row: PinRow }> {
  const code = newCode();
  const now = ctx.clock.now();
  const values = {
    codeHash: await slowHash(code),
    codeIssuedAt: now,
    codeExpiresAt: Instant.plus(now, Duration.hours(CODE_VALIDITY_DAYS * 24)),
    ...(reset ? { pinHash: null, pinSetAt: null, countsFrom: now } : {}),
  };
  const [saved] = row
    ? await ctx.tx.update(devicesPin).set({ ...values, version: sql`${devicesPin.version} + 1` }).where(eq(devicesPin.id, row.id)).returning()
    : await ctx.tx.insert(devicesPin).values({ organizationId: ctx.organization.id, personId, ...values }).returning();
  return { code, row: saved! };
}

/**
 * Issues the one-time code HR hands a worker in person, to set their PIN at a kiosk within
 * `CODE_VALIDITY_DAYS` days. A new code replaces one not yet used. Refused while the worker has a
 * PIN (`resetPin` is the way then). Answers the code, this once.
 */
export const issuePinCode = withoutReplay(defineCommand('devices.issuePinCode', async (ctx, input: { personId: Id }): Promise<IssuedPinCode> => {
  const name = await coverPerson(ctx, input.personId);
  const row = await pinRow(ctx, input.personId, true);
  ctx.expectVersion(row?.version ?? 0);
  if (row?.pinHash) {
    throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.devices.errors.pin_active', message: 'devices: the worker has a PIN; reset it instead', details: { rule: 'pin_active' } });
  }
  const issued = await handOverCode(ctx, input.personId, row, false);
  await recordAuditEvent(ctx, {
    action: 'devices.pin.code_issued',
    subject: { kind: workerPinKind, id: issued.row.id, personId: input.personId },
    changes: [{ table: devicesPin, id: issued.row.id, fields: [devicesPin.codeHash, { column: devicesPin.codeExpiresAt, to: issued.row.codeExpiresAt }] }],
  });
  return { code: formatCode(issued.code), expiresAt: issued.row.codeExpiresAt!, status: statusOf(input.personId, name, issued.row, ctx.clock.now()) };
}));

/**
 * Resets a worker's PIN in person: the PIN is cleared, every lock and run of failures starts
 * afresh, and a new one-time code is handed over. Answers the code, this once.
 */
export const resetPin = withoutReplay(defineCommand('devices.resetPin', async (ctx, input: { personId: Id; reason?: string | null }): Promise<IssuedPinCode> => {
  const name = await coverPerson(ctx, input.personId);
  const row = await pinRow(ctx, input.personId, true);
  ctx.expectVersion(row?.version ?? 0);
  const issued = await handOverCode(ctx, input.personId, row, true);
  const reason = input.reason?.trim();
  await recordAuditEvent(ctx, {
    action: 'devices.pin.reset',
    subject: { kind: workerPinKind, id: issued.row.id, personId: input.personId },
    ...(reason ? { reason: reason.slice(0, 500) } : {}),
    changes: [{ table: devicesPin, id: issued.row.id, fields: [devicesPin.pinHash, devicesPin.codeHash, { column: devicesPin.countsFrom, to: issued.row.countsFrom }] }],
  });
  return { code: formatCode(issued.code), expiresAt: issued.row.codeExpiresAt!, status: statusOf(input.personId, name, issued.row, ctx.clock.now()) };
}));

/** Where one worker's PIN stands. */
export const pinStatus = defineQuery('devices.pinStatus', async (ctx, input: { personId: Id }): Promise<PinStatusView> => {
  const name = await coverPerson(ctx, input.personId);
  return statusOf(input.personId, name, await pinRow(ctx, input.personId, false), ctx.clock.now());
});

const SEARCH_LIMIT = 20;

/** Persons whose names match `text` (two characters at least) and whom the viewer's Grant covers, with their PIN state. */
export const searchPinPeople = defineQuery('devices.searchPinPeople', async (ctx, input: { text: string }): Promise<readonly PinStatusView[]> => {
  const text = input.text.trim();
  if (text.length < 2) return [];
  const matches = await people(ctx).search(ctx, { text, on: utcToday(ctx), limit: SEARCH_LIMIT });
  const found: PinStatusView[] = [];
  for (const personId of [...new Set(matches.map(match => match.personId))]) {
    let name: string;
    try {
      name = await coverPerson(ctx, personId);
    }
    catch (error) {
      if (HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'not_found')) continue;
      throw error;
    }
    found.push(statusOf(personId, name, await pinRow(ctx, personId, false), ctx.clock.now()));
  }
  return found;
});

/**
 * The Persons, among `personIds`, who can identify at a kiosk: with a PIN set, or with a one-time
 * code still valid to set one. A fact for another module's own projection (the intranet's "kiosk
 * only" on its Follow-up List), which decides access for its own subject: it answers no PIN state,
 * date or code, and nobody outside `personIds`.
 */
export async function kioskReachable(ctx: OperationContext, input: { readonly personIds: readonly Id[] }): Promise<Set<Id>> {
  const found = new Set<Id>();
  if (input.personIds.length === 0) return found;
  const rows = await ctx.tx.select().from(devicesPin)
    .where(and(eq(devicesPin.organizationId, ctx.organization.id), inArray(devicesPin.personId, [...new Set(input.personIds)])));
  const now = ctx.clock.now();
  for (const row of rows) {
    const state = stateOf(row, now);
    if (state === 'active' || state === 'code_issued') found.add(row.personId);
  }
  return found;
}

// ---------------------------------------------------------------------------------------------
// At a kiosk

/** The kiosk asking: a Device of kind `kiosk` holding a capability that identifies a worker. */
async function kioskOf(ctx: OperationContext): Promise<DevicePrincipal> {
  const principal = await devicePrincipal(ctx, {});
  if (!principal || principal.kind !== 'kiosk' || !principal.capabilities.some(code => deviceCapability(code)?.identifiesWorker)) {
    throw new HuvelaError('no_permission', { i18nKey: 'huvela.devices.errors.not_a_kiosk', message: 'devices: only an enrolled kiosk identifies a worker' });
  }
  return principal;
}

async function attemptsFor(ctx: OperationContext, deviceId: Id, personId: Id | null, now: Instant): Promise<AttemptRecord[]> {
  const fromDevice = Instant.minus(now, lookback('device'));
  const fromWorker = Instant.minus(now, lookback('worker'));
  const rows = await ctx.tx.select().from(devicesAttempt).where(and(
    eq(devicesAttempt.organizationId, ctx.organization.id),
    personId === null
      ? and(eq(devicesAttempt.deviceId, deviceId), gt(devicesAttempt.at, fromDevice))
      : or(and(eq(devicesAttempt.deviceId, deviceId), gt(devicesAttempt.at, fromDevice)), and(eq(devicesAttempt.personId, personId), gt(devicesAttempt.at, fromWorker))),
  ));
  return rows.map(row => ({ at: row.at, deviceId: row.deviceId, personId: row.personId, outcome: row.outcome }));
}

/** Records one attempt and its audit event, and drops this Device's attempts past their keeping. */
async function recordAttempt(ctx: CommandContext, kiosk: DevicePrincipal, personId: Id | null, outcome: AttemptOutcome, now: Instant): Promise<void> {
  const [row] = await ctx.tx.insert(devicesAttempt).values({ organizationId: ctx.organization.id, deviceId: kiosk.deviceId, personId, outcome, at: now }).returning();
  await ctx.tx.delete(devicesAttempt).where(and(
    eq(devicesAttempt.organizationId, ctx.organization.id),
    eq(devicesAttempt.deviceId, kiosk.deviceId),
    lt(devicesAttempt.at, Instant.minus(now, ATTEMPTS_KEPT)),
  ));
  const succeeded = outcome === 'identified' || outcome === 'pin_set';
  await recordAuditEvent(ctx, {
    action: succeeded ? 'devices.identification.succeeded' : 'devices.identification.refused',
    subject: { kind: deviceKind, id: kiosk.deviceId, legalEntityId: kiosk.legalEntityId, ...(personId ? { personId } : {}) },
    changes: [{ table: devicesAttempt, id: row!.id, fields: [{ column: devicesAttempt.outcome, to: outcome }] }],
  });
}

const refusal = (reason: RefusalReason, fallback: readonly Fallback[], extra: { attemptsLeft?: number | null; until?: Instant | null } = {}): Refusal => ({
  outcome: 'refused',
  reason,
  i18nKey: `huvela.devices.refusals.${reason}`,
  attemptsLeft: extra.attemptsLeft ?? null,
  until: extra.until ?? null,
  fallback,
});

const lockedRefusal = (verdict: Extract<Gate, { state: 'locked' }>): Refusal =>
  refusal(verdict.scope === 'device' ? 'device_busy' : 'locked', verdict.fallback, { until: verdict.until });

const TRY_AGAIN: readonly Fallback[] = ['browser', 'hr_records'];
const ASK_HR: readonly Fallback[] = ['ask_hr_for_code', 'browser', 'hr_records'];

/** The worker an identifier names at this kiosk today, or `null`. */
async function workerAt(ctx: OperationContext, kiosk: DevicePrincipal, identifier: string, now: Instant) {
  const zone = await timeZoneFor(ctx, { legalEntityId: kiosk.legalEntityId, establishmentId: kiosk.establishmentId, on: utcToday(ctx) });
  const on = Instant.inZone(now, zone.zone).date;
  return workerDirectory().find(ctx, { legalEntityId: kiosk.legalEntityId, identifier, on });
}

/** The first steps of both ceremonies: the Device's own limit, who the identifier names, the worker's locks. */
async function admit(ctx: CommandContext, kiosk: DevicePrincipal, identifier: string, now: Instant): Promise<
  | { readonly refused: Refusal }
  | { readonly refused: null; readonly worker: { personId: Id; relationshipId: Id }; readonly row: PinRow | undefined }
> {
  const busy = gate({ now, deviceId: kiosk.deviceId, personId: null, attempts: await attemptsFor(ctx, kiosk.deviceId, null, now) });
  if (busy.state === 'locked') {
    await recordAttempt(ctx, kiosk, null, 'device_busy', now);
    return { refused: lockedRefusal(busy) };
  }
  const worker = await workerAt(ctx, kiosk, identifier, now);
  if (!worker) {
    await recordAttempt(ctx, kiosk, null, 'not_recognised', now);
    return { refused: refusal('not_recognised', TRY_AGAIN) };
  }
  const row = await pinRow(ctx, worker.personId, true);
  const verdict = gate({ now, deviceId: kiosk.deviceId, personId: worker.personId, countsFrom: row?.countsFrom ?? null, attempts: await attemptsFor(ctx, kiosk.deviceId, worker.personId, now) });
  if (verdict.state === 'locked') {
    await recordAttempt(ctx, kiosk, worker.personId, 'locked', now);
    return { refused: lockedRefusal(verdict) };
  }
  return { refused: null, worker, row };
}

/** After a failure: locked now, or how many tries are left. */
async function afterFailure(ctx: CommandContext, kiosk: DevicePrincipal, personId: Id, row: PinRow | undefined, now: Instant): Promise<Refusal> {
  const verdict = gate({ now, deviceId: kiosk.deviceId, personId, countsFrom: row?.countsFrom ?? null, attempts: await attemptsFor(ctx, kiosk.deviceId, personId, now) });
  if (verdict.state === 'locked') return lockedRefusal(verdict);
  return refusal('not_recognised', TRY_AGAIN, { attemptsLeft: verdict.attemptsLeft });
}

const identified = (kiosk: DevicePrincipal, worker: { personId: Id; relationshipId: Id }, at: Instant): Identified => ({
  outcome: 'identified',
  personId: worker.personId,
  relationshipId: worker.relationshipId,
  deviceId: kiosk.deviceId,
  capabilities: kiosk.capabilities,
  at,
});

const identifications = defineTransactionState('devices.identifications', () => new WeakSet<Identified>());

/** Internal coordinator seam: the worker must have presented their PIN in this transaction. */
export function requireIdentifiedWorker(ctx: OperationContext, worker: Identified): void {
  if (ctx.actor.kind !== 'machine' || ctx.actor.principalId !== `device:${worker.deviceId}` || !identifications.of(ctx).has(worker)) {
    throw new HuvelaError('no_permission', { message: 'A current device identification is required' });
  }
}

export interface IdentifyInput {
  /** What the worker typed or their badge gave: a Registration Number of the kiosk's Legal Entity. */
  readonly code: string;
  readonly pin: string;
}

/**
 * Identifies a worker at a kiosk from their identifier and PIN (the device principal only). Every
 * attempt is recorded; a refusal is answered, never thrown: an identifier or PIN not recognised
 * (the same answer for both, with the tries left), no PIN yet (`set_pin` when a code waits), a lock
 * of the worker at this Device or everywhere, or a Device refusing for a few minutes.
 */
export const identify = defineCommand('devices.identify', async (ctx, input: IdentifyInput): Promise<Identification> => {
  const kiosk = await kioskOf(ctx);
  const identifier = normaliseIdentifier(input.code);
  if (identifier === null) throw refuseInput('identifier_required', 'code');
  if (!looksLikePin(input.pin)) throw refuseInput('pin_format', 'pin');
  const now = ctx.clock.now();
  const admitted = await admit(ctx, kiosk, identifier, now);
  if (admitted.refused) return admitted.refused;
  const { worker, row } = admitted;
  if (!row?.pinHash) {
    await recordAttempt(ctx, kiosk, worker.personId, 'pin_not_set', now);
    return stateOf(row, now) === 'code_issued' ? refusal('set_pin', []) : refusal('pin_not_set', ASK_HR);
  }
  if (!(await slowHashMatches(input.pin, row.pinHash))) {
    await recordAttempt(ctx, kiosk, worker.personId, 'wrong_pin', now);
    return afterFailure(ctx, kiosk, worker.personId, row, now);
  }
  await recordAttempt(ctx, kiosk, worker.personId, 'identified', now);
  const proof = Object.freeze(identified(kiosk, worker, now));
  identifications.of(ctx).add(proof);
  return proof;
});

export interface SetPinInput {
  /** What the worker typed or their badge gave, as for `identify`. */
  readonly code: string;
  /** The one-time code HR handed over. */
  readonly oneTimeCode: string;
  /** The new PIN. */
  readonly pin: string;
}

/**
 * Sets a worker's PIN at a kiosk from the one-time code HR handed over in person (the device
 * principal only), and identifies them. A PIN that breaks a rule is refused as invalid input before
 * anything is recorded; a wrong or expired code is a failure that counts toward the locks.
 */
export const setPin = defineCommand('devices.setPin', async (ctx, input: SetPinInput): Promise<Identification> => {
  const kiosk = await kioskOf(ctx);
  const identifier = normaliseIdentifier(input.code);
  if (identifier === null) throw refuseInput('identifier_required', 'code');
  const problem = pinProblem(input.pin, identifier);
  if (problem) throw refuseInput(problem, 'pin');
  const now = ctx.clock.now();
  const admitted = await admit(ctx, kiosk, identifier, now);
  if (admitted.refused) return admitted.refused;
  const { worker, row } = admitted;
  if (!row || stateOf(row, now) !== 'code_issued') {
    await recordAttempt(ctx, kiosk, worker.personId, 'no_code', now);
    return refusal('no_code', ASK_HR);
  }
  const code = normaliseCode(input.oneTimeCode);
  if (code === null || !(await slowHashMatches(code, row.codeHash!))) {
    await recordAttempt(ctx, kiosk, worker.personId, 'wrong_code', now);
    return afterFailure(ctx, kiosk, worker.personId, row, now);
  }
  const [saved] = await ctx.tx.update(devicesPin).set({
    pinHash: await slowHash(input.pin),
    pinSetAt: now,
    codeHash: null,
    codeIssuedAt: null,
    codeExpiresAt: null,
    version: sql`${devicesPin.version} + 1`,
  }).where(eq(devicesPin.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'devices.pin.set',
    subject: { kind: workerPinKind, id: saved!.id, personId: worker.personId },
    changes: [{ table: devicesPin, id: saved!.id, fields: [devicesPin.pinHash, devicesPin.codeHash, { column: devicesPin.pinSetAt, to: now }] }],
  });
  await recordAttempt(ctx, kiosk, worker.personId, 'pin_set', now);
  return identified(kiosk, worker, now);
});
