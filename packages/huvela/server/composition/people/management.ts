/**
 * Composition registration of operation group `management` of the `people` area: the area's
 * adapter of the people port (complete: names, relationships, placement, managers and the
 * population predicates), registered in every environment in place of the development cast, then
 * the group's own registrations (subject kind, Notification types, due work, the people list's
 * worklist, and the reactions to Movements, cancellations and unit changes). Run at boot by
 * `server/composition/people.ts`, in the group order.
 */
import { registerPeoplePort } from '../../kernel/people-port';
import { peoplePortAdapter, registerManagement } from '../../areas/people';

export function register(): void {
  registerPeoplePort(peoplePortAdapter);
  registerManagement();
}
