/**
 * Operation group `relationships/positions` of the `people` area, server side (ADR 0017): the
 * people half of Positions. Re-exported by the area's entry point. `org` owns the Positions and
 * never imports `people`; this group answers what `org` asks about the Assignments that reference
 * them and keeps the Assignment the single read truth.
 *
 * - `positionHoldersAnswer`: the answer to `org.positionHolders` (holdings with the holder's
 *   full-time equivalent, the Assignment rows the backfill links, the link step, and one Movement
 *   per holder when a filled Position's unit or Job changes).
 * - `positionHolderUsage`: the answer to `org.usage` for Positions.
 * - `positionForAssignment` / `assertPositionHold`: the Position part of the Assignment fact group
 *   (placement): with position management on, an Assignment references a Position whose unit and
 *   Job it mirrors, within its capacity.
 *
 * Hidden: the link step's Corrections and the origin they carry; that every reader still reads
 * only the Assignment.
 */
export { assertPositionHold, positionForAssignment } from './check';
export type { PositionHoldResult } from './check';
export { positionHoldersAnswer } from './holders';
export { positionHolderUsage } from './usage';
