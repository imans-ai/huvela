/**
 * The capability map (ADR 0005): what a Country Pack supports, port by port, on a date. It is
 * derived from what packs register, never declared apart from the code that does the work: a pack
 * that registers no implementation of a port, or none covering the date, does not support it.
 */
import type { LocalDate } from '../../time';

export const CAPABILITY_LEVELS = ['supported', 'partial', 'unsupported'] as const;
export type CapabilityLevel = (typeof CAPABILITY_LEVELS)[number];

/** The period an implementation covers and how well. `null` dates are open. */
export interface Coverage {
  readonly level: Exclude<CapabilityLevel, 'unsupported'>;
  readonly from: LocalDate | null;
  readonly until: LocalDate | null;
  /** Copy keys saying what is left out (`partial`) or how it works. */
  readonly notes: readonly string[];
}

/** A port's capability on a date, with the period it holds for. */
export interface Capability {
  readonly level: CapabilityLevel;
  readonly notes: readonly string[];
  readonly from: LocalDate | null;
  readonly until: LocalDate | null;
}

const UNSUPPORTED: Capability = Object.freeze({ level: 'unsupported', notes: [], from: null, until: null });

const holds = (coverage: Coverage, on: LocalDate) =>
  (coverage.from === null || coverage.from <= on) && (coverage.until === null || on <= coverage.until);

const overlap = (a: Coverage, b: Coverage) =>
  (a.from === null || b.until === null || a.from <= b.until) && (b.from === null || a.until === null || b.from <= a.until);

/** Checks the periods one pack registered for one port: none ends before it starts, none overlaps another. */
export function checkCoverages(port: string, pack: string, coverages: readonly Coverage[]): readonly Coverage[] {
  coverages.forEach((coverage, index) => {
    if (coverage.from !== null && coverage.until !== null && coverage.until < coverage.from) {
      throw new Error(`Port ${port} of pack ${pack}: a period ends before it starts (${coverage.from} to ${coverage.until})`);
    }
    if (coverages.slice(index + 1).some(other => overlap(coverage, other))) {
      throw new Error(`Port ${port} of pack ${pack}: two registered periods overlap`);
    }
  });
  return coverages;
}

/** The capability on a date: the registered period holding it, or `unsupported`. */
export function capabilityOn(coverages: readonly Coverage[], on: LocalDate): Capability {
  const found = coverages.find(coverage => holds(coverage, on));
  return found ? { level: found.level, notes: found.notes, from: found.from, until: found.until } : UNSUPPORTED;
}
