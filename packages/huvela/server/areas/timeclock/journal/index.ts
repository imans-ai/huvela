/**
 * Operation group `journal` of the `timeclock` area, server side (ADR 0041): the Recorder Journal,
 * the punch and its receipt, re-exported by the area's entry point.
 *
 * - `recordPunch(ctx, { relationshipId?, collector, idempotencyKey, declaredDirection?, position?, deviceClock?, deviceZone? })`
 *   → `{ receipt, alerts, replayed, serverNow }`: the signed-in worker's own mark. Never refused for
 *   a business reason; a retry with the same key returns the first punch.
 * - `myTime`, `myPunches`, `receipt`, `receiptsSince`: the worker's punch page, marks and receipts
 *   (self only, logged by the access module).
 * - `journal(ctx, { recorderId, from?, to?, afterSequence?, limit? })`: a Recorder's records for the
 *   specialist, those of people outside the reader's population left out and counted.
 * - `punches(ctx, { relationshipIds, from, to })`: the stable read `worktime` binds to, with the
 *   imported marks attributed later from the Attribution Inbox (the `files` group's).
 * - `verifyJournal(ctx, { recorderId, fromSequence? })`: the Recorder's own chain checked.
 * - `seedDemoPunches`: the demo's batched entry (refused outside a demo Organization).
 * - Event `timeclock.punch.recorded.v1` (`punchRecorded`) and the watched stream `timeclock.punch`
 *   (`punchStream`); the registries `registerPunchZoneSource` and `registerPunchAlertSource` that
 *   `worktime` fills (in `ports.ts`).
 *
 * Hidden: the gapless sequence under the Recorder's row lock, both hash chains, the canonical text,
 * idempotency, annotations (`probable_duplicate`, `status_not_active`, `clock_skew`, zones), the legal
 * zone, the Recorder and policy a punch lands on, the report to the `periods` kernel.
 */
export { recordPunch } from './punch';
export type { PunchResult, RecordPunchInput } from './punch';
export { myPunches, myTime, punches, receipt, receiptsSince, RECENT_RECEIPTS } from './reads';
export { journal } from './range';
export type { JournalLine, JournalRange, JournalView } from './range';
export type { MyTimeRelationship, MyTimeView, PunchMark } from './reads';
export type { ReceiptView } from './views';
export { verifyJournal } from './append';
export { seedDemoPunches } from './seed';
export type { SeedPunch } from './seed';
export { punchRecorded, punchStream } from './events';
export { journalEntryKind } from './kinds';
export { PUNCH_ANNOTATIONS } from './domain/annotations';
export type { PunchAnnotation } from './domain/annotations';
export { COLLECTORS, DIRECTIONS, IDENTIFICATIONS, JOURNAL_KINDS, TRANSPORTS } from './schema';
export type { Collector, Direction, Identification, JournalKind, Transport } from './schema';
export { registerJournal } from './registration';
export { registerPunchAlertSource, registerPunchZoneSource } from './ports';
export type { PunchAlert, PunchAlertSource, PunchZoneSource } from './ports';
export * as journalInputs from './inputs';
