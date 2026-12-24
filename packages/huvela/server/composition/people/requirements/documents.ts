/**
 * Composition registration of operation group `requirements/documents` of the `people` area: the
 * `generic` pack's `people.requirements` implementation, handed to the group as the fallback for
 * packs without one, the `br` pack's with the statutory document set, then the group's own
 * registrations (subject kinds, the Documents tab's rule, the upload guard, the HR alert, the
 * renewal due work and the reaction to a confirmed relationship). Run at boot by
 * `server/composition/people.ts`, in the group order.
 */
import { registerPortImplementation } from '../../../kernel/country';
import { registerRequirementsDocuments, useGenericRequirements } from '../../../areas/people';
import { brPeopleRequirements } from '../../../packs/br/people';
import { genericPeopleRequirements } from '../../../packs/generic/people';

export function register(): void {
  registerPortImplementation(genericPeopleRequirements);
  useGenericRequirements(genericPeopleRequirements.implementation);
  registerPortImplementation(brPeopleRequirements);
  registerRequirementsDocuments();
}
