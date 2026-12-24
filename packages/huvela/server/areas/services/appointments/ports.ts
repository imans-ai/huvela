/**
 * Ports declared by operation group `appointments` of the `services` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { type TypeInput, normalize, termsInput } from './terms';

export interface AppointmentTypeRegistration extends Omit<TypeInput, 'audience'> {
  readonly ownerModule: string;
  readonly onBooking?: (ctx: CommandContext, booking: { appointmentId: Id; ownerRef: Id | null; relationshipId: Id; start: Instant; place: string | null }) => Promise<void>;
  readonly onOutcome?: (ctx: CommandContext, result: { appointmentId: Id; ownerRef: Id | null; state: 'completed' | 'no_show' | 'cancelled' }) => Promise<void>;
}

const registered = new Map<string, { desk: string; terms: ReturnType<typeof normalize> } & Pick<AppointmentTypeRegistration, 'onBooking' | 'onOutcome'>>();

/** Code-owned types take precedence over local types, and remain in their owner's compartment. */
export function registerAppointmentType(input: AppointmentTypeRegistration): () => void {
  const config = termsInput.parse(input);
  if (!input.ownerModule || input.ownerModule === 'services' || registered.has(input.key)) throw new TypeError(`Invalid appointment registration: ${input.key}`);
  if (config.modes.includes('video') && !config.videoLink) throw new TypeError('A video appointment needs a link');
  registered.set(input.key, { desk: config.desk, terms: normalize(config, input.ownerModule), onBooking: input.onBooking, onOutcome: input.onOutcome });
  return () => {
    registered.delete(input.key);
  };
}

export function registeredAppointmentType(key: string) {
  return registered.get(key);
}
