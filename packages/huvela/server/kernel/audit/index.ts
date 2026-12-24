/**
 * Server entry point of the `audit` kernel module: audit events, the access-log store and the
 * evidence chain (ADR 0011).
 *
 * The module's only public surface (ADR 0010). What it hides: hashing and chain heads, the
 * triggers that make its tables (and any module's Evidence tables) immutable, and the disposal
 * exemption those triggers recognise. It exposes no update or delete path.
 *
 * - Every command: `recordAuditEvent(ctx, { action, subject, reason?, changes? })`. A command
 *   that records none is refused at commit (`requireAuditEvents`, installed by the composition
 *   root and by every test context). Kernel bookkeeping (outbox delivery) says so with
 *   `exemptFromAudit`; areas never do.
 * - The access projection (with document read links) and the privacy kernel's exports and
 *   restricted reads only: `writeAccessLog(ctx, entry)`.
 * - Unattributed reports: `registerUnattributedSource(command)` from the owning area's composition
 *   file declares a command as a door; while it is the outermost operation every audit event is
 *   recorded with no actor (actor kind `unattributed`, the door as actor id), `recordAuditEvent`
 *   accepts `actor: null` (refused outside a door), and a read of sensitive data is refused.
 * - Evidence owners: `appendEvidence(ctx, { source, id, contentHash })`, and
 *   `verifyEvidenceChain(ctx, { from?, to? })` for anyone who must show the chain is intact.
 * - Migrations: `SELECT "huvela"."make_immutable"('"huvela"."<table>"');` (installed by migration
 *   0040) makes a table immutable. `underDisposal(ctx, work)` is the privacy kernel's privileged
 *   disposal path past those triggers.
 * - The screens that show the logs: `auditTrail(ctx, filter, scope)` and
 *   `accessLogEntries(ctx, filter, { scope, reason })`, kept to the caller's population; reading
 *   the access log is itself logged. Either pages by `after` or, given `page`, by number with the
 *   total. `auditFacets` and `accessLogFacets` list the actors (and actions) a viewer's filters offer.
 * - `auditMergeRepoint`: a merge of two Persons leaves the events and the access log as they were
 *   (registered with the people port from the module's composition file).
 */
export { exemptFromAudit, recordAuditEvent, requireAuditEvents } from './events';
export type { AuditChange, AuditEventInput, AuditField, AuditSubject } from './events';
export { registerUnattributedSource } from './unattributed';
export type { UnattributedDoor } from './unattributed';
export { writeAccessLog } from './access-log';
export type { AccessKind, AccessLogEntry } from './access-log';
export { appendEvidence, verifyEvidenceChain } from './chain';
export type { ChainRange, ChainVerification, EvidenceInput } from './chain';
export type { ChainProblem } from './domain/chain';
export { underDisposal } from './disposal';
export { auditMergeRepoint } from './merge';
export { accessLogEntries, accessLogFacets, auditFacets, auditTrail } from './trail';
export type { AccessLogView, AuditTrailEntry, LogFacets, LogFilter, LogPage, LogScope, LoggedSubject } from './trail';
export { ACCESS_KINDS } from './schema';
export type { QueryDescriptor } from './schema';
/** For this module's `domain/` code, which may import types only through the entry point. */
export type { DataClass } from '../../db/schema/columns';
