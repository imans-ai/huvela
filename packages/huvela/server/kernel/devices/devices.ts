/**
 * Devices and their credentials (ADR 0173): enrolment for an Establishment with a kind and the
 * Device Capabilities it may use, rotation and revocation of its credential, the list, and the
 * device principal the bearer resolver turns a credential into.
 *
 * A Device's credential is random, shown once, and kept only as a hash. The bearer resolver finds
 * the Device from it and answers a machine credential that holds no Host Permission; what the
 * Device may do is the capabilities it was enrolled with, which `devicePrincipal` and
 * `requireDeviceCapability` read on every request. Revocation is final and published, so the
 * modules that bound the Device to something of theirs (a Recorder) can journal it.
 */
import { type SQL, and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDatabase } from '@imans/app-kit';
import type { MachineCredential, MachineCredentialRequest } from '@imans/app-kit/server';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type Command, type CommandContext, type CommandOptions, type Context, type OperationContext, defineCommand, defineQuery } from '../http';
import { Id, defineSubjectKind } from '../ids';
import { defineEventType, publish } from '../outbox';
import { getEstablishment, listEstablishments } from '../structure';
import { Instant } from '../time';
import { type DeviceCapability, checkCapabilities, deviceCapability, deviceCapabilityList } from './capabilities';
import { DEVICE_KINDS, type DeviceKind, devicesDevice } from './schema';
import { credentialHash, isDeviceCredential, newCredential } from './secrets';

export const deviceKind = defineSubjectKind('device');

/** The Host Permission for enrolling Devices and administering Worker PINs. */
export const DEVICES_MANAGE = 'huvela.devices.manage';

/** The prefix of a device principal's id (`device:<id>`). */
const PRINCIPAL_PREFIX = 'device:';

/** Published when a Device is revoked; `timeclock` journals it for the Recorder it was bound to. */
export const deviceRevoked = defineEventType('devices.device.revoked.v1', z.object({
  deviceId: Id.schema,
  establishmentId: Id.schema,
  kind: z.enum(DEVICE_KINDS),
  revokedAt: Instant.schema,
}));

type DeviceRow = typeof devicesDevice.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

/** A capability as a Device carries it. */
export interface DeviceCapabilityView {
  readonly code: string;
  readonly labelKey: string;
  readonly identifiesWorker: boolean;
}

export interface DeviceView {
  readonly id: Id;
  readonly name: string;
  readonly establishmentId: Id;
  /** `null` when the Establishment has no name on today's date. */
  readonly establishmentName: string | null;
  readonly legalEntityId: Id;
  readonly kind: DeviceKind;
  readonly capabilities: readonly DeviceCapabilityView[];
  readonly state: 'active' | 'revoked';
  /** The credential's last four characters. */
  readonly credentialHint: string;
  readonly credentialIssuedAt: Instant;
  readonly rotations: number;
  readonly enrolledAt: Instant;
  readonly revokedAt: Instant | null;
  readonly revokedReason: string | null;
  /** For `If-Match`. */
  readonly version: number;
}

/** What enrolment and rotation answer: the Device and its credential, shown this once. */
export interface IssuedCredential {
  readonly device: DeviceView;
  /** The bearer credential to install on the Device. Never shown again. */
  readonly credential: string;
}

export interface DevicesView {
  readonly items: readonly DeviceView[];
}

/** The device principal of a request: which Device asks, where, and what it may do. */
export interface DevicePrincipal {
  readonly deviceId: Id;
  readonly name: string;
  readonly establishmentId: Id;
  readonly legalEntityId: Id;
  readonly kind: DeviceKind;
  /** The enrolled capabilities that are still registered and fit the kind. */
  readonly capabilities: readonly string[];
}

const capabilityView = (code: string): DeviceCapabilityView | null => {
  const capability = deviceCapability(code);
  return capability ? { code, labelKey: capability.labelKey, identifiesWorker: capability.identifiesWorker } : null;
};

function viewOf(row: DeviceRow, establishmentName: string | null): DeviceView {
  return {
    id: row.id,
    name: row.name,
    establishmentId: row.establishmentId,
    establishmentName,
    legalEntityId: row.legalEntityId,
    kind: row.kind,
    capabilities: row.capabilities.flatMap((code) => {
      const view = capabilityView(code);
      return view ? [view] : [];
    }),
    state: row.revokedAt === null ? 'active' : 'revoked',
    credentialHint: row.credentialHint,
    credentialIssuedAt: row.credentialIssuedAt,
    rotations: row.rotations,
    enrolledAt: row.createdAt,
    revokedAt: row.revokedAt,
    revokedReason: row.revokedReason,
    version: row.version,
  };
}

async function establishmentNames(ctx: OperationContext): Promise<Map<Id, string>> {
  const rows = await listEstablishments(ctx, { includeInactive: true });
  return new Map(rows.flatMap(item => (item.attributes ? [[item.id, item.attributes.name] as const] : [])));
}

async function viewWithName(ctx: OperationContext, row: DeviceRow): Promise<DeviceView> {
  return viewOf(row, (await establishmentNames(ctx)).get(row.establishmentId) ?? null);
}

// ---------------------------------------------------------------------------------------------
// Errors

function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.devices.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `devices: ${rule}`,
    details: field ? { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } : { rule },
  });
}

const notFound = () => new HuvelaError('not_found', { params: { subject: 'device' }, message: 'devices: no Device' });

/**
 * A command whose result holds a secret: an idempotency key is refused, because the runner would
 * keep the result (the secret) to replay it.
 */
export function withoutReplay<I, O>(command: Command<I, O>): Command<I, O> {
  const guarded = (ctx: Context, input: I, options: CommandOptions = {}): Promise<O> => {
    if (options.idempotencyKey !== undefined) {
      return Promise.reject(new HuvelaError('invalid_input', {
        i18nKey: 'huvela.devices.errors.no_replay',
        message: `${command.operation} answers a secret once and takes no idempotency key`,
      }));
    }
    return command(ctx, input, options);
  };
  return Object.freeze(Object.assign(guarded, { operation: command.operation, kind: 'command' as const }));
}

// ---------------------------------------------------------------------------------------------
// Commands

const NAME_MAX = 80;
const REASON_MAX = 500;

function checkName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw refuse('invalid_input', 'name_required', 'name');
  if (trimmed.length > NAME_MAX) throw refuse('invalid_input', 'name_too_long', 'name');
  return trimmed;
}

export interface EnrolDeviceInput {
  readonly name: string;
  readonly establishmentId: Id;
  readonly kind: DeviceKind;
  readonly capabilities: readonly string[];
}

/**
 * Enrols a Device for an Establishment in use, as a `kiosk` or a `notice_screen`, with the
 * registered capabilities that fit its kind (at least one). Answers its credential, this once.
 */
export const enrolDevice = withoutReplay(defineCommand('devices.enrol', async (ctx, input: EnrolDeviceInput): Promise<IssuedCredential> => {
  const name = checkName(input.name);
  if (!(DEVICE_KINDS as readonly string[]).includes(input.kind)) throw refuse('invalid_input', 'unknown_kind', 'kind');
  const capabilities = checkCapabilities(input.kind, input.capabilities);
  const establishment = await getEstablishment(ctx, { id: input.establishmentId });
  if (!establishment.active) throw refuse('domain_rule_violated', 'establishment_inactive', 'establishmentId');
  const issued = newCredential();
  const now = ctx.clock.now();
  const [row] = await ctx.tx.insert(devicesDevice).values({
    organizationId: ctx.organization.id,
    name,
    establishmentId: establishment.id,
    legalEntityId: establishment.legalEntityId,
    kind: input.kind,
    capabilities,
    credentialHash: issued.hash,
    credentialHint: issued.hint,
    credentialIssuedAt: now,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'devices.device.enrolled',
    subject: { kind: deviceKind, id: row!.id, legalEntityId: row!.legalEntityId },
    changes: [{
      table: devicesDevice,
      id: row!.id,
      fields: [
        { column: devicesDevice.name, to: name },
        { column: devicesDevice.establishmentId, to: establishment.id },
        { column: devicesDevice.kind, to: input.kind },
        { column: devicesDevice.capabilities, to: capabilities.join(',') },
        devicesDevice.credentialHash,
      ],
    }],
  });
  return { device: viewOf(row!, establishment.attributes?.name ?? null), credential: issued.credential };
}));

async function lockDevice(ctx: CommandContext, deviceId: Id): Promise<DeviceRow> {
  const [row] = await ctx.tx.select().from(devicesDevice)
    .where(and(eq(devicesDevice.organizationId, ctx.organization.id), eq(devicesDevice.id, deviceId)))
    .for('update');
  if (!row) throw notFound();
  return row;
}

/**
 * Issues a new credential for an active Device (send its `version` with `If-Match`): the old one
 * stops working at once. Answers the new credential, this once.
 */
export const rotateDevice = withoutReplay(defineCommand('devices.rotate', async (ctx, input: { deviceId: Id }): Promise<IssuedCredential> => {
  const row = await lockDevice(ctx, input.deviceId);
  ctx.expectVersion(row.version);
  if (row.revokedAt !== null) throw refuse('domain_rule_violated', 'device_revoked', null);
  const issued = newCredential();
  const now = ctx.clock.now();
  const [saved] = await ctx.tx.update(devicesDevice).set({
    credentialHash: issued.hash,
    credentialHint: issued.hint,
    credentialIssuedAt: now,
    rotations: row.rotations + 1,
    version: sql`${devicesDevice.version} + 1`,
  }).where(eq(devicesDevice.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'devices.device.rotated',
    subject: { kind: deviceKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{
      table: devicesDevice,
      id: row.id,
      fields: [devicesDevice.credentialHash, { column: devicesDevice.rotations, from: row.rotations, to: row.rotations + 1 }],
    }],
  });
  return { device: await viewWithName(ctx, saved!), credential: issued.credential };
}));

/**
 * Revokes a Device for good, with a reason (send its `version` with `If-Match`): its credential
 * stops working at once, and `devices.device.revoked.v1` is published.
 */
export const revokeDevice = defineCommand('devices.revoke', async (ctx, input: { deviceId: Id; reason: string }): Promise<DeviceView> => {
  const reason = input.reason.trim();
  if (reason === '') throw refuse('invalid_input', 'reason_required', 'reason');
  if (reason.length > REASON_MAX) throw refuse('invalid_input', 'reason_too_long', 'reason');
  const row = await lockDevice(ctx, input.deviceId);
  ctx.expectVersion(row.version);
  if (row.revokedAt !== null) throw refuse('domain_rule_violated', 'device_revoked', null);
  const now = ctx.clock.now();
  const [saved] = await ctx.tx.update(devicesDevice).set({
    revokedAt: now,
    revokedReason: reason,
    version: sql`${devicesDevice.version} + 1`,
  }).where(eq(devicesDevice.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'devices.device.revoked',
    subject: { kind: deviceKind, id: row.id, legalEntityId: row.legalEntityId },
    reason,
    changes: [{ table: devicesDevice, id: row.id, fields: [{ column: devicesDevice.revokedAt, to: now }] }],
  });
  await publish(ctx, deviceRevoked, {
    subject: { kind: deviceKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { deviceId: row.id, establishmentId: row.establishmentId, kind: row.kind, revokedAt: now },
  });
  return viewWithName(ctx, saved!);
});

// ---------------------------------------------------------------------------------------------
// Queries

export interface DeviceFilters {
  readonly establishmentId?: Id | null;
  readonly kind?: DeviceKind | null;
  /** Revoked Devices too; default only active ones. */
  readonly includeRevoked?: boolean;
}

/** The Organization's Devices, by Establishment name and then by name; active ones unless `includeRevoked`. */
export const devices = defineQuery('devices.list', async (ctx, filters: DeviceFilters): Promise<DevicesView> => {
  const conditions: (SQL | undefined)[] = [
    eq(devicesDevice.organizationId, ctx.organization.id),
    filters.establishmentId ? eq(devicesDevice.establishmentId, filters.establishmentId) : undefined,
    filters.kind ? eq(devicesDevice.kind, filters.kind) : undefined,
    filters.includeRevoked ? undefined : isNull(devicesDevice.revokedAt),
  ];
  const rows = await ctx.tx.select().from(devicesDevice).where(and(...conditions)).orderBy(asc(devicesDevice.name), asc(devicesDevice.id));
  if (rows.length === 0) return { items: [] };
  const names = await establishmentNames(ctx);
  const items = rows.map(row => viewOf(row, names.get(row.establishmentId) ?? null));
  const place = (item: DeviceView) => item.establishmentName ?? '';
  return { items: [...items].sort((a, b) => place(a).localeCompare(place(b)) || a.name.localeCompare(b.name)) };
});

/** The registered Device Capabilities, for the enrolment form. */
export const deviceCapabilities = defineQuery('devices.capabilities', async (_ctx, _input: Record<string, unknown>): Promise<{ readonly items: readonly DeviceCapability[] }> => ({
  items: deviceCapabilityList(),
}));

const PRINCIPAL = /^device:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/**
 * The device principal of the request, or `null` when a Host User or another machine asks, or when
 * the Device was revoked since the Host resolved its credential.
 */
export const devicePrincipal = defineQuery('devices.principal', async (ctx, _input: Record<string, unknown>): Promise<DevicePrincipal | null> => {
  if (ctx.actor.kind !== 'machine') return null;
  const match = PRINCIPAL.exec(ctx.actor.principalId);
  if (!match) return null;
  const [row] = await ctx.tx.select().from(devicesDevice).where(and(
    eq(devicesDevice.organizationId, ctx.organization.id),
    eq(devicesDevice.id, match[1] as Id),
    isNull(devicesDevice.revokedAt),
  ));
  if (!row) return null;
  return {
    deviceId: row.id,
    name: row.name,
    establishmentId: row.establishmentId,
    legalEntityId: row.legalEntityId,
    kind: row.kind,
    capabilities: row.capabilities.filter(code => deviceCapability(code)?.kinds.includes(row.kind) ?? false),
  };
});

/**
 * The device principal of the request when it holds `capability`; `no_permission` otherwise (a Host
 * User, a revoked Device, or a Device enrolled without it). What an area's kiosk operation calls
 * first.
 */
export async function requireDeviceCapability(ctx: OperationContext, capability: string): Promise<DevicePrincipal> {
  const principal = await devicePrincipal(ctx, {});
  if (!principal || !principal.capabilities.includes(capability)) {
    throw new HuvelaError('no_permission', {
      i18nKey: 'huvela.devices.errors.capability_missing',
      params: { capability },
      message: `devices: the request is not from a Device enrolled with ${capability}`,
    });
  }
  return principal;
}

// ---------------------------------------------------------------------------------------------
// The bearer resolver

/**
 * Turns a presented bearer secret into the machine credential of an active Device, or `null` when
 * it is not one of ours, was rotated away or was revoked (each as unusable as no credential). The
 * credential holds no Host Permission: a Device's routes are open to any session and its
 * operations call `requireDeviceCapability`.
 */
export async function resolveDeviceCredential(request: Pick<MachineCredentialRequest, 'secret'> & { readonly database: { readonly db: AppDatabase } }): Promise<MachineCredential | null> {
  if (!isDeviceCredential(request.secret)) return null;
  const [row] = await request.database.db.select({
    id: devicesDevice.id,
    organizationId: devicesDevice.organizationId,
    name: devicesDevice.name,
  }).from(devicesDevice).where(and(eq(devicesDevice.credentialHash, credentialHash(request.secret)), isNull(devicesDevice.revokedAt))).limit(1);
  if (!row) return null;
  return { id: `${PRINCIPAL_PREFIX}${row.id}`, organizationId: row.organizationId, label: row.name, permissions: [] };
}
