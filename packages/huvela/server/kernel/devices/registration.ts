/**
 * What the `devices` kernel module registers at boot, called from its composition file: its subject
 * kinds; how far the derived rules reach for `huvela.devices.manage` (neither: administering a
 * worker's PIN needs a Grant); the bearer resolver that turns a device credential into a device
 * principal; and how the Person ids it keeps move when two Persons are merged.
 */
import { registerMachineCredentials } from '@imans/app-kit/server';
import { and, eq } from 'drizzle-orm';
import { registerCapability } from '../access';
import type { CommandContext } from '../http';
import { type Id, subjectKinds } from '../ids';
import { type MergeRepoint, registerMergeRepoint } from '../people-port';
import { DEVICES_MANAGE, deviceKind, resolveDeviceCredential } from './devices';
import { workerPinKind } from './pins';
import { devicesAttempt, devicesPin } from './schema';

/** The app code the Host offers bearer secrets of `/api/huvela/**` to. */
const APP_CODE = 'huvela';

/**
 * Moves the merged-away Person's PIN and attempts to the survivor. When the survivor already has a
 * PIN record, the merged-away one is dropped: the survivor keeps their own PIN.
 */
async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = ctx.organization.id;
  const [from] = await ctx.tx.select({ id: devicesPin.id }).from(devicesPin).where(and(eq(devicesPin.organizationId, organization), eq(devicesPin.personId, input.from)));
  if (from) {
    const [to] = await ctx.tx.select({ id: devicesPin.id }).from(devicesPin).where(and(eq(devicesPin.organizationId, organization), eq(devicesPin.personId, input.to)));
    if (to) await ctx.tx.delete(devicesPin).where(eq(devicesPin.id, from.id));
    if (!to) await ctx.tx.update(devicesPin).set({ personId: input.to }).where(eq(devicesPin.id, from.id));
  }
  await ctx.tx.update(devicesAttempt).set({ personId: input.to }).where(and(eq(devicesAttempt.organizationId, organization), eq(devicesAttempt.personId, input.from)));
}

const mergeRepoint: MergeRepoint = { module: 'devices', moves: [devicesPin.personId, devicesAttempt.personId], repoint };

export function registerDevices(): void {
  subjectKinds.register(deviceKind, 'devices');
  subjectKinds.register(workerPinKind, 'devices');
  registerCapability(DEVICES_MANAGE, { owner: 'devices', self: 'none', manager: 'none' });
  registerMachineCredentials(APP_CODE, request => resolveDeviceCredential(request));
  registerMergeRepoint(mergeRepoint);
}
