/**
 * The group's pack ports, asked for a Legal Entity on the date of the fact: the implementation, or
 * `null` when the entity's pack has none (the `generic` pack, or a date outside coverage), so the
 * callers record facts and leave every statutory answer out instead of failing.
 */
import { type Port, capability, portFor } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import { type LeavesPort, type ProtectionPort, type ReportingPort, leavesPort, protectionPort, reportingPort } from './ports';

type Entity = { readonly country: string };

function optional<I>(entity: Entity, port: Port<I>, on: LocalDate): I | null {
  if (capability(entity, port, on).level === 'unsupported') return null;
  return portFor(entity, port, on);
}

export const leavesOf = (entity: Entity, on: LocalDate): LeavesPort | null => optional(entity, leavesPort, on);
export const reportingOf = (entity: Entity, on: LocalDate): ReportingPort | null => optional(entity, reportingPort, on);
export const protectionOf = (entity: Entity, on: LocalDate): ProtectionPort | null => optional(entity, protectionPort, on);
