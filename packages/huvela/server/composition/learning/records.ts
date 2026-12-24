/**
 * Composition registration of operation group `records` of the `learning` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/learning.ts`, in the group order.
 */
import { certificateFields, historySheet, quizAttemptKind } from '../../areas/learning';
import { defineMergeField, registerMergeField } from '../../kernel/documents';
import { registerSheet } from '../../kernel/import';
import { subjectKinds } from '../../kernel/ids';

export function register(): void {
  subjectKinds.register(quizAttemptKind, 'learning');
  registerMergeField(...certificateFields.map(defineMergeField));
  registerSheet(historySheet);
}
