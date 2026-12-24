/**
 * Composition registration of operation group `spine` of the `people` area: the Population Spine,
 * registered once with the `analytics` kernel; the `generic` and `br` packs'
 * `people.separationClass` implementations; and the rebuild that follows every write to the
 * Timelines the spine is derived from. Run at boot by `server/composition/people.ts`, in the group
 * order.
 */
import { registerSpine } from '../../kernel/analytics';
import { registerPortImplementation } from '../../kernel/country';
import { populationSpine, registerPeopleSpine } from '../../areas/people';
import { brPeopleSeparationClass } from '../../packs/br/people';
import { genericPeopleSeparationClass } from '../../packs/generic/people';

export function register(): void {
  registerSpine(populationSpine);
  registerPortImplementation(genericPeopleSeparationClass);
  registerPortImplementation(brPeopleSeparationClass);
  registerPeopleSpine();
}
