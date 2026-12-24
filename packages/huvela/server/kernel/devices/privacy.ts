/**
 * The personal data the `devices` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * - `devices.worker_pin`: that a Person has a Worker PIN or a one-time code waiting, and when; the
 *   PIN and the code themselves are kept only as slow hashes and are never exported. They identify
 *   the worker at a kiosk for what the kiosk records for the employment (a punch, an
 *   acknowledgement): the basis is the contract. Kept as long as the records of the relationship
 *   (`labour.records`) and erased with them.
 * - `devices.identification`: each attempt to identify at a Device, with what it came to, for the
 *   rate limits and the lock that protect the PIN: the employer's legitimate interest in the
 *   security of the ceremony. Kept thirty days (`devices.identification_attempts`); the module
 *   drops older attempts itself.
 *
 * Not legal advice.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { devicesAttempt, devicesDevice, devicesPin } from './schema';

/** Whether the Person has a PIN or a code waiting, and when; never a hash. */
async function exportPin(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({
    pinSetAt: devicesPin.pinSetAt,
    codeIssuedAt: devicesPin.codeIssuedAt,
    codeExpiresAt: devicesPin.codeExpiresAt,
  }).from(devicesPin).where(and(eq(devicesPin.organizationId, ctx.organization.id), eq(devicesPin.personId, personId)));
}

async function erasePin(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(devicesPin).where(and(eq(devicesPin.organizationId, ctx.organization.id), eq(devicesPin.personId, personId)));
}

/** The Person's attempts: at which Device, when, and what each came to. */
async function exportAttempts(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({ device: devicesDevice.name, at: devicesAttempt.at, outcome: devicesAttempt.outcome })
    .from(devicesAttempt)
    .innerJoin(devicesDevice, and(eq(devicesDevice.organizationId, devicesAttempt.organizationId), eq(devicesDevice.id, devicesAttempt.deviceId)))
    .where(and(eq(devicesAttempt.organizationId, ctx.organization.id), eq(devicesAttempt.personId, personId)))
    .orderBy(asc(devicesAttempt.at));
}

async function eraseAttempts(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(devicesAttempt).where(and(eq(devicesAttempt.organizationId, ctx.organization.id), eq(devicesAttempt.personId, personId)));
}

export const privacy = [
  {
    activity: 'devices.worker_pin',
    purposeKey: 'huvela.devices.privacy.worker_pin',
    dataClasses: ['directory'],
    tables: [devicesPin],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportPin,
    erase: erasePin,
  },
  {
    activity: 'devices.identification',
    purposeKey: 'huvela.devices.privacy.identification',
    dataClasses: ['directory'],
    tables: [devicesAttempt],
    legalBasis: 'legitimate_interest',
    retention: 'devices.identification_attempts',
    export: exportAttempts,
    erase: eraseAttempts,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
