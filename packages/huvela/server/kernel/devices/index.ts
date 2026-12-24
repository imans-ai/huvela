/**
 * Server entry point of the `devices` kernel module: Device enrolment, device credentials, the
 * Worker PIN, the identification ceremony and the Device Capability registry (ADR 0173).
 *
 * The module's only public surface (ADR 0010).
 *
 * - Devices (routes need `huvela.devices.manage`): `enrolDevice(ctx, { name, establishmentId, kind,
 *   capabilities })` and `rotateDevice(ctx, { deviceId })` answer `{ device, credential }`, the
 *   bearer credential shown this once; `revokeDevice(ctx, { deviceId, reason })` is final and
 *   publishes `devices.device.revoked.v1` (`deviceRevoked`), which `timeclock` journals;
 *   `devices(ctx, { establishmentId?, kind?, includeRevoked? })`. A command that answers a secret
 *   refuses an idempotency key, whose replay would keep the secret.
 * - The device principal: the Host resolves a device credential presented as a bearer token on
 *   `/api/huvela/**` through the resolver this module registers, into a machine principal that holds
 *   no Host Permission. A Device's route therefore declares `ANY_SESSION`, and its operation calls
 *   `requireDeviceCapability(ctx, code)` first (or `devicePrincipal(ctx, {})` to read which Device
 *   asks). A principal carries only the capabilities the Device was enrolled with.
 * - Worker PIN, by HR in person (needs a Grant of `huvela.devices.manage` covering the Person):
 *   `issuePinCode(ctx, { personId })` and `resetPin(ctx, { personId, reason? })` answer
 *   `{ code, expiresAt, status }`, the one-time code shown this once; `pinStatus`,
 *   `searchPinPeople`. For another module's own projection, `kioskReachable(ctx, { personIds })`
 *   answers who among them can identify at a kiosk (a PIN, or a code still valid), nothing more.
 * - At a kiosk (device principal only): `setPin(ctx, { code, oneTimeCode, pin })` and
 *   `identify(ctx, { code, pin })`, where `code` is the worker's Registration Number, typed or read
 *   from a badge. Both answer `Identified` or a `Refusal` (reason, tries left or lock end, fallback),
 *   never a silent refusal, and record every attempt.
 * - Composition only: `registerDeviceCapability({ code, kinds, identifiesWorker })` (codes are
 *   `<module folder>.<name>`, such as `timeclock.punch`; copy at
 *   `huvela.<folder>.device_capabilities.<name>`), `registerWorkerDirectory` (the people area's
 *   answer to "whom does this identifier name"), `registerDevices`.
 *
 * Hidden: credential generation and hashing, the slow hash of PINs and codes, PIN rules, the rate
 * limits per Device and per worker, the short lock and its release, the time zone of the kiosk's
 * date, retention of attempts. Never exposed: a credential, PIN or code after it was answered; a
 * PIN in an export, a log or an audit event. Not here: what follows an identification (a punch, an
 * Acceptance) belongs to the caller, and the binding of a Device to a Recorder is `timeclock`'s.
 */
export {
  DEVICES_MANAGE, deviceCapabilities, deviceKind, devicePrincipal, deviceRevoked, devices, enrolDevice, requireDeviceCapability, resolveDeviceCredential, revokeDevice,
  rotateDevice,
} from './devices';
export type { DeviceCapabilityView, DeviceFilters, DevicePrincipal, DeviceView, DevicesView, EnrolDeviceInput, IssuedCredential } from './devices';
export {
  PIN_STATES, REFUSAL_REASONS, identify, issuePinCode, kioskReachable, pinStatus, requireIdentifiedWorker, resetPin, searchPinPeople, setPin, workerPinKind,
} from './pins';
export type { IdentifyInput, Identification, Identified, IssuedPinCode, PinState, PinStatusView, Refusal, RefusalReason, SetPinInput } from './pins';
export { deviceCapabilityList, registerDeviceCapability } from './capabilities';
export type { DeviceCapability, DeviceCapabilityInput } from './capabilities';
export { registerWorkerDirectory } from './ports';
export type { IdentifiedWorker, WorkerDirectory } from './ports';
export { DEVICE_KINDS } from './schema';
export type { DeviceKind } from './schema';
export { FALLBACKS, LIMITS, LOCK_SCOPES } from './domain/limits';
export type { Fallback, LockScope } from './domain/limits';
export { CODE_LENGTH, CODE_VALIDITY_DAYS, PIN_LENGTH } from './domain/pin';
export { registerDevices } from './registration';
export * as devicesInputs from './inputs';
