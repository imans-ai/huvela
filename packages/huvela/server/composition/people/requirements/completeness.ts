/**
 * Composition registration of operation group `requirements/completeness` of the `people` area:
 * the confirmation check of the relationship core, the "incomplete records" worklist, the record
 * badge and the reaction that opens HR's Task when a relationship is left without a manager. Run
 * at boot by `server/composition/people.ts`, in the group order, after the documents group.
 */
import { registerRequirementsCompleteness } from '../../../areas/people';

export function register(): void {
  registerRequirementsCompleteness();
}
