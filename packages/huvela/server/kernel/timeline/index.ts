/**
 * Server entry point of the `timeline` kernel module: Timelines, effective-dated facts with
 * supersession (ADR 0006).
 *
 * The module's only public surface (ADR 0010). An owner keeps its own typed table and writes it
 * only through this module. What it hides: half-open intervals, closing and superseding rows
 * (rows are never edited, so "as known at" stays exact), serialising writers per subject, the
 * overlap check and its trigger, the origin rules, and telling Period Locks what changed.
 *
 * - Schema: `timelineTable(name, valueColumns, extra?)` builds the owner's table; its migration
 *   calls `SELECT "huvela"."make_timeline"('"huvela"."<table>"');`,
 *   which installs the overlap re-check and refuses any update but a supersession.
 * - Declaration: `defineTimeline({ name, table, subject, originRequired?, anchors? })` returns the
 *   operations: `change`, `correct`, `cancelFuture`, `at`, `atMany` and `history`. Each write may
 *   carry an origin, `{ movementId }` or `{ importRunId }`, and records its audit event.
 * - A read before the subject's first row, or of a subject with no row, is `unknown` with the
 *   date the Timeline is known from: never null, never a guess.
 * - Kernel only: `observeTimelineWrites` and `pinReadings`, for the `periods` module.
 */
export { ROW_KINDS, isTimelineTable, timelineTable } from './columns';
export type { AnyTimelineTable, RowKind } from './columns';
export { defineTimeline, observeTimelineWrites, pinReadings } from './timeline';
export type {
  CancellationInput, ChangeInput, CorrectionInput, KnownReading, Origin, Pin, ReadInput, SubjectAnchors, SupersededEntry, Timeline,
  TimelineDeclaration, TimelineEntry, TimelineHistory, TimelineReading, TimelineValue, TimelineValueInput, TimelineWrite,
  TimelineWriteObserver, UnknownReading,
} from './timeline';
export type { Interval } from './domain/intervals';
