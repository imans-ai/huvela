/**
 * Ports declared by operation group `positions` of the `org` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import; nothing here imports a store.
 *
 * - `registerPositionHolders` (`org.positionHolders`, ADR 0017): `org` never imports `people`, yet a
 *   Position's occupancy, its capacity check, the backfill and the Movements for its holders all
 *   depend on the Assignments that reference it. `people` answers through this port, registered
 *   from its composition file (`relationships/positions`). With nothing registered, no Position has
 *   a holder and the backfill finds nothing to link.
 *
 * The answer never names a person: holdings carry the relationship id only so that capacity can
 * tell one holder from another; `org` never shows or stores it.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

/** An Assignment that references a Position over `[from, until)`, with the holder's full-time equivalent. */
export interface PositionHolding {
  readonly positionId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly from: LocalDate;
  /** First day it no longer holds (the next Assignment row, or the day after the relationship ends); `null`: open. */
  readonly until: LocalDate | null;
  /** The holder's full-time equivalent as a decimal text; `'1'` when the contract states none. */
  readonly fte: string;
}

/** An Assignment row with no Position yet, in force on or after the day position management starts. */
export interface UnlinkedAssignment {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  /** The first day of the row that the backfill links (the row's start, or the switch day if later). */
  readonly from: LocalDate;
  readonly until: LocalDate | null;
  readonly unitId: Id;
  readonly jobId: Id;
  /** The Establishment of the relationship's work setting on `from`; `null` when none is recorded. */
  readonly establishmentId: Id | null;
  readonly fte: string;
}

/** The link the backfill asks for: the Assignment row of a relationship that starts on `rowFrom` now references `positionId`. */
export interface PositionLink {
  readonly relationshipId: Id;
  readonly from: LocalDate;
  readonly positionId: Id;
}

export interface PositionHolders {
  /** The holdings of the Positions that reach into `[from, until)` (`until` `null`: open). */
  holdings(ctx: OperationContext, input: { readonly positionIds: readonly Id[]; readonly from: LocalDate; readonly until?: LocalDate | null }): Promise<readonly PositionHolding[]>;
  /** Every Assignment row of a relationship in force on or after `on` that references no Position. */
  unlinked(ctx: OperationContext, input: { readonly on: LocalDate }): Promise<readonly UnlinkedAssignment[]>;
  /** Links Assignment rows to Positions from `on`, writing no new fact; returns how many rows it linked. Idempotent. */
  link(ctx: CommandContext, input: { readonly on: LocalDate; readonly links: readonly PositionLink[] }): Promise<number>;
  /**
   * Writes one Movement per holder so that their Assignments mirror the Position's new unit and Job
   * from `effectiveDate`, in the caller's transaction; refused as a whole when one cannot be
   * written. Returns the Movements written.
   */
  realign(ctx: CommandContext, input: {
    readonly positionId: Id;
    readonly effectiveDate: LocalDate;
    readonly unitId: Id;
    readonly jobId: Id;
    readonly relationshipIds: readonly Id[];
  }): Promise<readonly { readonly relationshipId: Id; readonly movementId: Id }[]>;
}

let registered: PositionHolders | null = null;

/** Registers the people answer, from its composition file. Returns the unregistration, for tests. */
export function registerPositionHolders(answer: PositionHolders): () => void {
  registered = answer;
  return () => {
    if (registered === answer) registered = null;
  };
}

/** The registered answer, or `null`. Read by the `positions` group only. */
export function positionHolders(): PositionHolders | null {
  return registered;
}
