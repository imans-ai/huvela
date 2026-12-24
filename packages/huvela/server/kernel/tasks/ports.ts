/**
 * The port of the tasks module: the record kinds another module answers for (ADR 0080). A Task
 * whose required evidence is `{ kind: 'record', recordKind }` is completed with a reference to a
 * record that module owns (a Delivery, a Work Access, a filing); the tasks module asks the module's
 * registered check whether that record is there, as it asks `documents` about a Document. The
 * owning module registers its check from its composition file:
 *
 *   registerRecordEvidence('assets.delivery', async (ctx, { ref, personId }) => ...);
 *
 * A check answers `{ ready: true }` or `{ ready: false, rule }`, where `rule` names the copy
 * `huvela.tasks.errors.<rule>` (`evidence_not_found`, `evidence_not_ready`, `evidence_other_person`)
 * or a rule of the owning module's own (`huvela.<module>.errors.<rule>` is its to write). A record
 * kind nobody registered is refused when a Checklist or a Task names it, and a reference to one
 * answers `evidence_unsupported`.
 */
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { RECORD_KIND } from './domain/checklist';

/** Whether the evidence completes the Task, or why not (`huvela.tasks.errors.<rule>`). */
export type EvidenceCheck = { readonly ready: true } | { readonly ready: false; readonly rule: string };

/** What a record check is asked about: the reference given, and the Checklist's Person and record. */
export interface RecordEvidenceQuestion {
  readonly ref: string;
  /** The Person the Checklist is about, if any. */
  readonly personId: Id | null;
  /** The relationship the Checklist is about, if any. */
  readonly relationshipId: Id | null;
  /** The area's record the Checklist belongs to. */
  readonly subject: { readonly kind: string; readonly id: Id };
}

/** The check a module registers for one record kind. */
export type RecordEvidenceCheck = (ctx: OperationContext, question: RecordEvidenceQuestion) => Promise<EvidenceCheck>;

const checks = new Map<string, RecordEvidenceCheck>();

/**
 * Registers the check of a record kind (`<module folder>.<snake_case>`), from the owning module's
 * composition file. A kind is registered once. Returns the unregistration, for tests.
 */
export function registerRecordEvidence(kind: string, check: RecordEvidenceCheck): () => void {
  if (!RECORD_KIND.test(kind)) throw new TypeError(`A record kind is <module>.<snake_case>, not "${kind}"`);
  if (checks.has(kind)) throw new TypeError(`The record kind ${kind} is already registered`);
  checks.set(kind, check);
  return () => {
    if (checks.get(kind) === check) checks.delete(kind);
  };
}

/** The registered check of a record kind, if any. */
export function recordEvidenceCheck(kind: string): RecordEvidenceCheck | undefined {
  return checks.get(kind);
}
