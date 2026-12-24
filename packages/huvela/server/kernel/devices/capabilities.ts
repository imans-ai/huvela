/**
 * The Device Capability registry (ADR 0173). An area declares, from its composition file, one thing
 * an enrolled Device may do: its code (`<module folder>.<snake_case>`, such as `timeclock.punch`),
 * the enrolment kinds it fits and whether it identifies a worker with a PIN.
 *
 * The list is code and closed: a Device is enrolled only with registered capabilities that fit its
 * kind. A capability that identifies a worker never fits a Notice Screen, which never receives a
 * PIN or personal data. A capability is not a Host Permission: the device principal holds none,
 * so an area cannot mint one through a Device.
 */
import { HuvelaError } from '../errors';
import { DEVICE_KINDS, type DeviceKind } from './schema';

/** What an area declares. */
export interface DeviceCapabilityInput {
  readonly code: string;
  readonly kinds: readonly DeviceKind[];
  readonly identifiesWorker: boolean;
}

/** A registered capability, with the copy key of its label (`huvela.<folder>.device_capabilities.<name>`, in the area's own locale file). */
export interface DeviceCapability {
  readonly code: string;
  readonly kinds: readonly DeviceKind[];
  readonly identifiesWorker: boolean;
  readonly labelKey: string;
}

const CODE = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.([a-z][a-z0-9]*(?:_[a-z0-9]+)*)$/;

const registry = new Map<string, DeviceCapability>();

function same(a: DeviceCapability, b: DeviceCapability): boolean {
  return a.identifiesWorker === b.identifiesWorker && a.kinds.join() === b.kinds.join();
}

/**
 * Declares a Device Capability (composition only). Registering the same declaration again is
 * harmless; a different one under a taken code, a code outside the `<module folder>.<snake_case>`
 * grammar or under `huvela.`, no kind, an unknown kind, or a capability that identifies a worker on
 * a Notice Screen is a programming error. Returns the unregistration, for tests.
 */
export function registerDeviceCapability(input: DeviceCapabilityInput): () => void {
  const match = CODE.exec(input.code);
  if (!match || match[1] === 'huvela') throw new TypeError(`A Device Capability's code is "<module folder>.<snake_case>", never a Host Permission: "${input.code}"`);
  const kinds = [...new Set(input.kinds)].sort();
  if (kinds.length === 0 || kinds.some(kind => !(DEVICE_KINDS as readonly string[]).includes(kind))) {
    throw new TypeError(`The Device Capability ${input.code} names the enrolment kinds it fits, among ${DEVICE_KINDS.join(', ')}`);
  }
  if (input.identifiesWorker && kinds.includes('notice_screen')) {
    throw new TypeError(`The Device Capability ${input.code} identifies a worker, and a Notice Screen never receives a PIN`);
  }
  const capability: DeviceCapability = Object.freeze({
    code: input.code,
    kinds: Object.freeze(kinds),
    identifiesWorker: input.identifiesWorker,
    labelKey: `huvela.${match[1]}.device_capabilities.${match[2]}`,
  });
  const existing = registry.get(input.code);
  if (existing && !same(existing, capability)) throw new TypeError(`The Device Capability ${input.code} is already registered differently`);
  if (existing) return () => undefined;
  registry.set(input.code, capability);
  return () => {
    if (registry.get(input.code) === capability) registry.delete(input.code);
  };
}

/** Every registered capability, by code. */
export function deviceCapabilityList(): readonly DeviceCapability[] {
  return [...registry.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** A registered capability, or `undefined`. */
export function deviceCapability(code: string): DeviceCapability | undefined {
  return registry.get(code);
}

/**
 * The capabilities a Device of `kind` is enrolled with: registered, fitting the kind, at least one,
 * sorted and without repeats. Refused with the code that does not fit.
 */
export function checkCapabilities(kind: DeviceKind, codes: readonly string[]): string[] {
  const unique = [...new Set(codes)].sort();
  if (unique.length === 0) {
    throw new HuvelaError('invalid_input', {
      i18nKey: 'huvela.devices.errors.no_capability',
      message: 'devices: a Device is enrolled with at least one capability',
      details: { rule: 'no_capability', issues: [{ path: ['capabilities'], code: 'no_capability', message: 'huvela.devices.errors.no_capability' }] },
    });
  }
  for (const code of unique) {
    const capability = registry.get(code);
    if (!capability) {
      throw new HuvelaError('invalid_input', {
        i18nKey: 'huvela.devices.errors.unknown_capability',
        params: { capability: code },
        message: `devices: no Device Capability ${code}`,
        details: { rule: 'unknown_capability', issues: [{ path: ['capabilities'], code: 'unknown_capability', message: 'huvela.devices.errors.unknown_capability' }] },
      });
    }
    if (!capability.kinds.includes(kind)) {
      throw new HuvelaError('domain_rule_violated', {
        i18nKey: 'huvela.devices.errors.capability_kind',
        params: { capability: code, kind },
        message: `devices: ${code} does not fit a ${kind}`,
        details: { rule: 'capability_kind', issues: [{ path: ['capabilities'], code: 'capability_kind', message: 'huvela.devices.errors.capability_kind' }] },
      });
    }
  }
  return unique;
}
