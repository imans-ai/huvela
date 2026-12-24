/**
 * Client entry point of the `devices` kernel module: what pages and other client code may import.
 * Never imports `server/` (ADR 0010).
 *
 * - `DevicesSection`: the Devices of Settings › Devices (enrol, rotate, revoke; the credential
 *   shown once).
 * - `WorkerPins`: Worker PINs handled by HR in person (a one-time code, a reset).
 * - The composables and the response types they read, for a later kiosk screen.
 */
export { useDeviceCapabilities, useDeviceCommands, useDevices, useEnrolDevice, usePinCommands, usePinSearch } from './queries';
export { DEVICE_KINDS, PIN_STATES } from './types';
export type { DeviceCapabilityRow, DeviceKind, DeviceRow, IssuedCredential, IssuedPinCode, PinState, PinStatusRow, RegisteredCapability } from './types';
export { default as DevicesSection } from './DevicesSection.vue';
export { default as WorkerPins } from './WorkerPins.vue';
