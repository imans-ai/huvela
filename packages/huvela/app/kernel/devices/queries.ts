/**
 * The devices module's reads and commands for the screens: one composable per route. A command
 * about one Device or one Person takes a getter of its id, read when it runs.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery } from '../screens';
import type { DeviceKind, DeviceRow, IssuedCredential, IssuedPinCode, PinStatusRow, RegisteredCapability } from './types';

const BASE = '/api/huvela/ui/devices';

/** The Organization's Devices; revoked ones too when asked. */
export function useDevices(filters: MaybeRefOrGetter<{ includeRevoked?: boolean }> = {}) {
  return useHuvelaQuery<{ items: DeviceRow[] }, DeviceRow[]>(BASE, {
    query: () => ({ includeRevoked: toValue(filters).includeRevoked ? 'true' : undefined }),
    select: response => response.items,
    isEmpty: rows => rows.length === 0,
  });
}

/** The registered Device Capabilities. */
export function useDeviceCapabilities() {
  return useHuvelaQuery<{ items: RegisteredCapability[] }, RegisteredCapability[]>(`${BASE}/capabilities`, {
    select: response => response.items,
  });
}

/** Persons the viewer's Grant covers whose names match `text` (two characters at least), with their PIN state. */
export function usePinSearch(text: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<PinStatusRow[]>(`${BASE}/pins`, {
    query: () => ({ text: toValue(text).trim() }),
    isEmpty: rows => rows.length === 0,
  });
}

/** Enrols a Device; answers its credential, this once. */
export function useEnrolDevice() {
  return useHuvelaCommand<{ name: string; establishmentId: string; kind: DeviceKind; capabilities: string[] }, IssuedCredential>('POST', BASE);
}

/** Rotates and revokes the Device `deviceId` names. */
export function useDeviceCommands(deviceId: MaybeRefOrGetter<string>) {
  return {
    rotate: useHuvelaCommand<Record<string, never>, IssuedCredential>('POST', () => `${BASE}/${toValue(deviceId)}/rotate`),
    revoke: useHuvelaCommand<{ reason: string }, DeviceRow>('POST', () => `${BASE}/${toValue(deviceId)}/revoke`),
  };
}

/** Hands the Person `personId` names a one-time code, or resets their PIN. */
export function usePinCommands(personId: MaybeRefOrGetter<string>) {
  return {
    issueCode: useHuvelaCommand<Record<string, never>, IssuedPinCode>('POST', () => `${BASE}/pins/${toValue(personId)}/code`),
    resetPin: useHuvelaCommand<{ reason?: string }, IssuedPinCode>('POST', () => `${BASE}/pins/${toValue(personId)}/reset`),
  };
}
