/**
 * Server entry point of the `periods` kernel module: Period Locks and Period Impacts (ADR 0006).
 *
 * The module's only public surface (ADR 0010). What it hides: pinning the Timeline rows a closed
 * artifact used (and refusing rows that changed since they were read), finding the locks a later
 * write touches, and recording one Period Impact per lock for its owner.
 *
 * - `definePeriodOwner({ owner, reopenPermission })` returns the owner's operations: `lock`,
 *   `reopen` (explicit, with a reason, for the owner's own Permission), `resolveImpact`,
 *   `impacts` and `locks`. Each command records its audit event.
 * - Impacts are recorded by the Timeline write itself, in its transaction: an owner never asks.
 * - Watched Streams (ADR 0044): `defineStream(name)` declares, once, a stream of writes that are
 *   not Timeline rows (`worktime.treatment`, `calendar.day`); `lock` takes `watches:
 *   [{ stream, subjectId }]` beside its readings; the writer calls `reportWrite(ctx, { stream,
 *   subjectId, from, to, cause })` inside its own command, and every locked period watching that
 *   stream and subject over an overlapping interval gets a Period Impact.
 * - Reads across owners, for writers: `isWatched(ctx, { stream, subjectId, interval })` (is
 *   anything closed on this?) and `locksTouching(ctx, { timeline, subjectId, interval })` (the
 *   locked periods a Timeline write there would touch, for a preview).
 * - The module declares no Permission and has no screen: the first area that closes a period
 *   shows its impact list.
 */
export { definePeriodOwner, defineStream, isWatched, locksTouching, periodImpactKind, periodLockKind, registerPeriods, reportWrite } from './periods';
export type {
  ArtifactRef, ImpactResolution, ImpactWrite, LockInput, LockState, LockTouch, PeriodImpactView, PeriodLockView, PeriodOwner, PeriodOwnerDeclaration,
  StreamCause, StreamWatch, StreamWrite, WatchedStream,
} from './periods';
