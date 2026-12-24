/**
 * Composition registration of the `country` kernel module: the two packs and their implementations
 * of the country module's own port (identifiers). Run once at boot by the composition root, before
 * every module that registers a pack implementation of its own port.
 */
import { registerCountryPack, registerPortImplementation } from '../kernel/country';
import { br, brIdentifiers } from '../packs/br';
import { generic, genericIdentifiers } from '../packs/generic';

export function register(): void {
  registerCountryPack(generic);
  registerCountryPack(br);
  registerPortImplementation(brIdentifiers, genericIdentifiers);
}
