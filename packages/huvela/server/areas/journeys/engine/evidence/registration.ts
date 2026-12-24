/**
 * How a Journey Action's key becomes a record kind of the `tasks` kernel (ADR 0080): the Task of an
 * Item completed by the action takes evidence `{ kind: 'record', recordKind: key, ref }`, and the
 * kernel asks the action's `status` whether the record is done. Called only by
 * `registerJourneyAction`, which runs from the owning module's composition file; it lives in a
 * `registration.ts` because it attaches to another module's registry.
 */
import { type RecordEvidenceCheck, registerRecordEvidence } from '../../../../kernel/tasks';

/** Registers the record kind of an action key with its check; returns the unregistration. */
export function bindRecordKind(key: string, check: RecordEvidenceCheck): () => void {
  return registerRecordEvidence(key, check);
}
