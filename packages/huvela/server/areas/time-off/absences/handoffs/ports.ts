/**
 * Ports the hand-offs of the `absences` group declare for other areas, re-exported by the group's
 * `ports.ts`.
 *
 * - `attendanceGaps` (implemented by time tracking): the settled days a person was expected and did
 *   not appear (its finding `no_marks_expected_day`), and the hand-back of a gap a specialist
 *   classified as "no absence". Until it is registered, the gap worklist is empty and says the
 *   source is not connected.
 *
 * The work-pattern port is the `entitlements` group's (`registerWorkPattern`); time
 * tracking's `expectedDays` answers it through the adapter described in `contracts.ts`.
 */
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';

/** One expected day with no marks, as time tracking settles it. */
export interface AttendanceGap {
  /** Stable reference of the gap in time tracking (its finding's key): the same day keeps it. */
  readonly key: string;
  readonly relationshipId: Id;
  readonly date: LocalDate;
  /** The contractual seconds expected that day, or `null` when time tracking does not say. */
  readonly expectedSeconds: number | null;
  /** Time tracking's revision of the day it reported, so a hand-back can name it. */
  readonly revision: string;
}

export interface AttendanceGapsProvider {
  /** The open gaps of some Legal Entities in a range (settled days only), or `unavailable`. */
  gaps(ctx: OperationContext, input: { legalEntityIds: readonly Id[]; relationshipId?: Id; from: LocalDate; to: LocalDate }): Promise<readonly AttendanceGap[] | 'unavailable'>;
  /**
   * A specialist decided the gap is no absence: time tracking resolves its finding its own way
   * (Finding Acknowledgement). Called inside the classifying command's transaction.
   */
  handBack(ctx: CommandContext, input: { key: string; relationshipId: Id; date: LocalDate; revision: string; note: string | null }): Promise<void>;
}

let provider: AttendanceGapsProvider | null = null;

/** Registers time tracking's provider from its composition file. Returns the unregistration, for tests. */
export function registerAttendanceGaps(next: AttendanceGapsProvider): () => void {
  provider = next;
  return () => {
    if (provider === next) provider = null;
  };
}

/** The registered provider, or `null` while time tracking does not exist. */
export function attendanceGapsProvider(): AttendanceGapsProvider | null {
  return provider;
}

export interface CompensatoryBank {
  reserve(ctx: CommandContext, input: { relationshipId: Id; interval: { from: LocalDate; to: LocalDate }; seconds: number; sourceRef: string }): Promise<unknown>;
  release(ctx: CommandContext, input: { sourceRef: string }): Promise<unknown>;
}

let bank: CompensatoryBank | null = null;

export function registerCompensatoryBank(provider: CompensatoryBank): () => void {
  bank = provider;
  return () => {
    if (bank === provider) bank = null;
  };
}

export const compensatoryBank = (): CompensatoryBank | null => bank;
