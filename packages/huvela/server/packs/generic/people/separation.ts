/**
 * The `generic` Country Pack's implementation of the `people.separationClass` port: no country, so
 * no official motive; it maps nothing, and the Separation Class of an exit comes from the
 * offboarding Modality, else `unknown`. Registered from the `people` area's `spine` composition
 * part.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type SeparationClassPort, peopleSeparationClassPort } from '../../../areas/people/ports';
import { generic } from '../pack';

const separation: SeparationClassPort = {
  classify: () => null,
};

export const genericPeopleSeparationClass = implementPort(generic, peopleSeparationClassPort, separation, {
  level: 'partial',
  notes: ['huvela.pack.generic.people.notes.separation_class_modality'],
});
